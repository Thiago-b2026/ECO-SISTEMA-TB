-- Crédito parcelado (18/12/2026): o PDV, a venda retroativa e a edição da venda passam a guardar em quantas vezes
-- o cartão de crédito foi parcelado (venda_pagamentos.parcelas; 1 = à vista; só vale para crédito, até 24x).
-- Para a loja a venda continua sendo do valor total (quem cobra as parcelas é a operadora do cartão).
-- Os relatórios (Dashboard) separam "Crédito" de "Crédito parcelado" nas formas de pagamento e mostram as formas por vendedor.

alter table public.venda_pagamentos add column if not exists parcelas smallint not null default 1;
alter table public.venda_pagamentos drop constraint if exists venda_pagamentos_parcelas_chk;
alter table public.venda_pagamentos add constraint venda_pagamentos_parcelas_chk
  check (parcelas between 1 and 24 and (parcelas = 1 or forma = 'credito'));

-- Gravação: troca o insert dos pagamentos nas 3 funções, a partir da versão QUE ESTÁ NO BANCO.
do $$
declare f text; def text; novo text;
begin
  foreach f in array array['finalizar_venda','lancar_venda_retroativa','_aplicar_edicao_venda'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = f and p.pronamespace = 'public'::regnamespace;
    novo := replace(def, 'insert into public.venda_pagamentos (venda_id, forma, valor, troco, meio_id)',
                         'insert into public.venda_pagamentos (venda_id, forma, valor, troco, meio_id, parcelas)');
    novo := replace(novo, 'nullif(_pg->>''meio_id'', '''')::uuid);',
                          'nullif(_pg->>''meio_id'', '''')::uuid,
              case when _pg->>''forma'' = ''credito'' then least(greatest(coalesce(nullif(_pg->>''parcelas'', '''')::int, 1), 1), 24) else 1 end);');
    -- edição: o antes/depois guarda as parcelas (mudar só as parcelas também é uma alteração registrada)
    novo := replace(novo, '''meio_id'', p.meio_id)', '''meio_id'', p.meio_id, ''parcelas'', p.parcelas)');
    if novo = def or novo !~ 'meio_id, parcelas\)' then raise exception 'Função % não foi alterada', f; end if;
    execute novo;
  end loop;
end $$;

CREATE OR REPLACE FUNCTION public.relatorio_vendas_extra(_loja_id uuid, _de date, _ate date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with base as (
    select v.*
      from public.vendas v
     where (_loja_id is null or v.loja_id = _loja_id)
       and public.pode_ver_loja(v.loja_id)
       and (v.data_venda at time zone 'America/Sao_Paulo')::date between _de and _ate
  ),
  fin as (
    -- valor cheio (preço × quantidade) e desconto total (itens + desconto na venda) de cada venda finalizada
    select b.id, b.total, coalesce(nullif(trim(b.vendedor_nome), ''), '—') as vendedor,
           extract(hour from b.data_venda at time zone 'America/Sao_Paulo')::int as hora,
           coalesce(i.bruto, b.subtotal + coalesce(b.desconto, 0), b.total) as bruto,
           coalesce(i.itens, 0) as itens
      from base b
      left join lateral (
        select sum(x.preco_unit * x.quantidade) as bruto, sum(x.quantidade) as itens
          from public.venda_itens x where x.venda_id = b.id
      ) i on true
     where b.status = 'finalizada'
  ),
  fin2 as (select f.*, greatest(0, round(f.bruto - f.total, 2)) as desconto from fin f)
  select jsonb_build_object(
    'itens', coalesce((select sum(itens) from fin2), 0),
    'bruto', coalesce((select sum(bruto) from fin2), 0),
    'desconto', coalesce((select sum(desconto) from fin2), 0),
    'cancelado_valor', coalesce((select sum(total) from base where status = 'cancelada'), 0),
    'cancelado_vendas', (select count(*) from base where status = 'cancelada'),
    -- crédito parcelado (2x ou mais) e formas de pagamento por vendedor (18/12/2026)
    'parcelado_valor', coalesce((select sum(p.valor - p.troco) from public.venda_pagamentos p join fin2 f on f.id = p.venda_id where p.forma = 'credito' and p.parcelas > 1), 0),
    'parcelado_vendas', (select count(distinct p.venda_id) from public.venda_pagamentos p join fin2 f on f.id = p.venda_id where p.forma = 'credito' and p.parcelas > 1),
    'pagamento_por_vendedor', coalesce((select jsonb_agg(x order by x.vendedor, x.valor desc) from (
        select f.vendedor,
               case when p.forma = 'credito' and p.parcelas > 1 then 'credito_parcelado' else p.forma::text end as forma,
               count(distinct f.id) as vendas,
               sum(p.valor - p.troco) as valor
          from fin2 f join public.venda_pagamentos p on p.venda_id = f.id
         group by 1, 2) x), '[]'),
    'por_hora', coalesce((select jsonb_agg(x order by x.hora) from (
        select h.hora, coalesce(sum(f.total), 0) as valor, count(f.id) as vendas
          from generate_series(0, 23) as h(hora)
          left join fin2 f on f.hora = h.hora
         group by h.hora) x), '[]'),
    'desconto_por_vendedor', coalesce((select jsonb_agg(x order by x.desconto desc, x.vendedor) from (
        select vendedor,
               count(*) as vendas,
               count(*) filter (where desconto > 0) as vendas_com_desconto,
               sum(bruto) as bruto,
               sum(total) as valor,
               sum(desconto) as desconto,
               case when sum(bruto) > 0 then round(sum(desconto) / sum(bruto) * 100, 2) else 0 end as pct
          from fin2 group by vendedor) x), '[]')
  );
$function$;

-- Formas de pagamento do relatório: "Crédito" e "Crédito parcelado" separados.
CREATE OR REPLACE FUNCTION public.relatorio_vendas(_loja_id uuid, _de date, _ate date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with v as (
    select * from public.vendas
    where status = 'finalizada'
      and (_loja_id is null or loja_id = _loja_id)
      and public.pode_ver_loja(loja_id)
      and (data_venda at time zone 'America/Sao_Paulo')::date between _de and _ate
  )
  select jsonb_build_object(
    'faturamento', coalesce((select sum(total) from v), 0),
    'vendas', (select count(*) from v),
    'ticket_medio', coalesce((select round(avg(total), 2) from v), 0),
    'custo', coalesce((select sum(i.custo_unit * i.quantidade) from public.venda_itens i join v on v.id = i.venda_id), 0),
    'por_forma', coalesce((select jsonb_agg(x) from (
        -- crédito parcelado (2x ou mais) aparece separado do crédito à vista
        select case when p.forma = 'credito' and p.parcelas > 1 then 'credito_parcelado' else p.forma::text end as forma,
               sum(p.valor - p.troco) as valor, count(distinct p.venda_id) as vendas
        from public.venda_pagamentos p join v on v.id = p.venda_id group by 1 order by 2 desc) x), '[]'),
    'por_dia', coalesce((select jsonb_agg(x) from (
        select (data_venda at time zone 'America/Sao_Paulo')::date as dia, sum(total) as valor, count(*) as vendas
        from v group by 1 order by 1) x), '[]'),
    'por_vendedor', coalesce((select jsonb_agg(x) from (
        select coalesce(vendedor_nome, '—') as vendedor, sum(total) as valor, count(*) as vendas
        from v group by 1 order by 2 desc) x), '[]')
  );
$function$;

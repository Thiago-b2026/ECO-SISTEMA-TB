-- Relatórios (Dashboard → RELATÓRIOS): o que faltava em relação ao painel antigo (Lovable).
--  - por_hora: vendas por horário (0h a 23h, fuso de São Paulo), pela data da venda
--  - desconto_por_vendedor: ranking de desconto (R$ e % sobre o valor cheio) de cada vendedor
--  - itens vendidos, vendas canceladas (valor e quantidade) e o total de descontos do período
-- Mesmo filtro do relatorio_vendas: loja (ou todas as que a pessoa vê) e data_venda entre _de e _ate.
create or replace function public.relatorio_vendas_extra(_loja_id uuid, _de date, _ate date)
returns jsonb language sql stable security definer set search_path = public as $$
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
$$;
revoke all on function public.relatorio_vendas_extra(uuid, date, date) from public, anon;
grant execute on function public.relatorio_vendas_extra(uuid, date, date) to authenticated;

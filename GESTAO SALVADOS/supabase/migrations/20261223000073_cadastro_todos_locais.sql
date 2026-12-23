-- Cadastro único visível em TODOS os locais (multiloja): cadastrou em um, aparece nos outros com estoque 0.
-- O estoque só muda com entrada ou transferência. A ficha do local (linha de produtos) é criada só quando alguém vai usar o
-- produto ali (garantir_ficha); criar as 3 mil fichas de uma vez em cada local impediria ligar cadastros repetidos
-- (vincular_catalogo não aceita os dois cadastros com ficha na mesma loja).

alter table public.produtos add column if not exists ficha_auto boolean not null default false;
comment on column public.produtos.ficha_auto is 'Ficha criada ao abrir, neste local, um produto cadastrado em outro (não conta como cadastro na produtividade).';

-- cadastros que ainda não têm ficha neste local (com o estoque dos outros). Fica fora o que já tem aqui o mesmo nome ou
-- código de barras em outro cadastro: esses são resolvidos em "Possíveis repetidos > Entre os locais".
-- Devolve um jsonb só, para não cair no limite de 1000 linhas da API.
create or replace function public.cadastro_outros_locais(_loja_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with fichas as materialized (
    select p.id, p.catalogo_id, p.loja_id, p.sku, p.titulo, p.codigo_barras, p.categoria, p.grade, p.preco_venda, p.preco_de,
           p.foto_url, p.unidade, p.estoque_atual, p.updated_at, l.nome as loja_nome,
           public.normalizar_nome(p.titulo) as nome_n, nullif(regexp_replace(coalesce(p.codigo_barras, ''), '\D', '', 'g'), '') as ean
      from public.produtos p join public.lojas l on l.id = p.loja_id and l.ativo and 'pdv' = any(l.sistemas)
     where public.pode_ver_loja(_loja_id) and p.ativo and p.loja_id <> _loja_id
  ), aqui as materialized (
    select catalogo_id, public.normalizar_nome(titulo) as nome_n, nullif(regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g'), '') as ean
      from public.produtos where loja_id = _loja_id
  ), um as (
    select distinct on (f.catalogo_id) f.* from fichas f
     where not exists (select 1 from aqui a where a.catalogo_id = f.catalogo_id)
       and not exists (select 1 from aqui a where a.nome_n = f.nome_n)
       and not exists (select 1 from aqui a where a.ean = f.ean and length(f.ean) >= 8)
     order by f.catalogo_id, f.estoque_atual desc, f.updated_at desc
  ), outros as (
    select catalogo_id, jsonb_agg(jsonb_build_object('loja', loja_nome, 'estoque', estoque_atual) order by loja_nome) as lista
      from fichas where estoque_atual > 0 group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'sku', u.sku, 'titulo', u.titulo, 'codigo_barras', u.codigo_barras,
           'categoria', u.categoria, 'grade', u.grade, 'preco_venda', u.preco_venda, 'preco_de', u.preco_de, 'foto_url', u.foto_url,
           'unidade', u.unidade, 'outros', coalesce(o.lista, '[]'::jsonb)) order by u.titulo, u.id), '[]'::jsonb)
    from um u left join outros o using (catalogo_id);
$$;

-- ficha deste local para um produto cadastrado em outro (estoque 0; nome, preço e SKU do cadastro)
create or replace function public.garantir_ficha(_produto uuid, _loja_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare _p public.produtos; _id uuid; _dup public.produtos; _ean text; _sku text;
begin
  if not (public.pode_cadastrar_produto() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'; end if;
  if not exists (select 1 from public.lojas where id = _loja_id and ativo and 'pdv' = any(sistemas)) then raise exception 'Local inválido.'; end if;
  select * into _p from public.produtos where id = _produto;
  if _p.id is null then raise exception 'Produto não encontrado.'; end if;
  perform 1 from public.catalogo where id = _p.catalogo_id for update;  -- dois cliques juntos não criam duas fichas
  select id into _id from public.produtos where catalogo_id = _p.catalogo_id and loja_id = _loja_id;
  if _id is not null then return _id; end if;
  _ean := nullif(regexp_replace(coalesce(_p.codigo_barras, ''), '\D', '', 'g'), '');
  select * into _dup from public.produtos where loja_id = _loja_id
     and (public.normalizar_nome(titulo) = public.normalizar_nome(_p.titulo)
          or (length(_ean) >= 8 and regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g') = _ean)) limit 1;
  if found then raise exception 'Este local já tem esse produto em outro cadastro (% · %). Ligue os dois em Estoque > Possíveis repetidos.', _dup.sku, _dup.titulo; end if;
  _sku := case when exists (select 1 from public.produtos where loja_id = _loja_id and sku = _p.sku)
               then 'A' || nextval('public.produtos_sku_seq') else _p.sku end;
  insert into public.produtos (loja_id, sku, codigo_barras, titulo, categoria, marca, grade, preco_venda, preco_de, custo_unit,
                               foto_url, ml_link, catalogo_id, cadastro_origem, ficha_auto)
  values (_loja_id, _sku, _p.codigo_barras, _p.titulo, _p.categoria, _p.marca, _p.grade, _p.preco_venda, _p.preco_de, _p.custo_unit,
          _p.foto_url, _p.ml_link, _p.catalogo_id, 'avulso', true)
  returning id into _id;
  return _id;
end $$;

revoke all on function public.cadastro_outros_locais(uuid), public.garantir_ficha(uuid, uuid) from public, anon;
grant execute on function public.cadastro_outros_locais(uuid), public.garantir_ficha(uuid, uuid) to authenticated;

-- copiada do banco em 23/12; só entrou "and not p.ficha_auto"
CREATE OR REPLACE FUNCTION public.produtividade_cadastro(_de date, _ate date, _loja_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(dia date, user_id uuid, usuario text, forma text, produtos bigint, unidades numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with base as (
    -- itens cadastrados nos lotes (busca no ML, planilha do lote, manual)
    select (li.created_at at time zone 'America/Sao_Paulo')::date as dia, li.operador_id as uid,
           case li.origem::text when 'busca' then 'Lote · busca ML' when 'planilha' then 'Lote · planilha' else 'Lote · manual' end as forma,
           li.quantidade::numeric as qtd
      from public.lote_itens li join public.lotes l on l.id = li.lote_id
     where (_loja_id is null or l.loja_id = _loja_id) and public.pode_ver_loja(l.loja_id)
       and (li.created_at at time zone 'America/Sao_Paulo')::date between _de and _ate
    union all
    -- produtos cadastrados direto (avulso ou planilha de produtos); os de lote já contam acima
    select (p.created_at at time zone 'America/Sao_Paulo')::date, p.created_by,
           case p.cadastro_origem when 'planilha' then 'Planilha de produtos' else 'Produto avulso' end,
           coalesce((select m.quantidade from public.stock_movements m
                      where m.produto_id = p.id and m.tipo = 'entrada' order by m.created_at limit 1), 0)
      from public.produtos p
     where p.lote_id is null and not p.ficha_auto and (_loja_id is null or p.loja_id = _loja_id) and public.pode_ver_loja(p.loja_id)
       and (p.created_at at time zone 'America/Sao_Paulo')::date between _de and _ate
  )
  select b.dia, b.uid, coalesce(pr.nome, '(sem usuário)'), b.forma, count(*), sum(b.qtd)
    from base b left join public.profiles pr on pr.id = b.uid
   where auth.uid() is not null and (public.pode_ver_produtividade(auth.uid()) or b.uid = auth.uid())
   group by 1, 2, 3, 4
   order by 1 desc, 3, 4;
$function$;

-- Produto de outro local agora traz também o lote de origem, para o filtro "Lote" do Estoque funcionar em qualquer local.
-- (a lista de Lotes passou a mostrar os lotes de todos os locais liberados para a pessoa; isso é só na tela, a RLS não mudou)
create or replace function public.cadastro_outros_locais(_loja_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with fichas as materialized (
    select p.id, p.catalogo_id, p.loja_id, p.sku, p.titulo, p.codigo_barras, p.categoria, p.grade, p.preco_venda, p.preco_de,
           p.foto_url, p.unidade, p.lote_id, p.estoque_atual, p.updated_at, l.nome as loja_nome,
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
           'unidade', u.unidade, 'lote_id', u.lote_id, 'outros', coalesce(o.lista, '[]'::jsonb)) order by u.titulo, u.id), '[]'::jsonb)
    from um u left join outros o using (catalogo_id);
$$;

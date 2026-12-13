-- Estoque mais claro (13/12/2026): item de lote só aparece no PDV depois de "Lançar no estoque".
-- 1) Lista de lotes: quantos itens já estão no estoque e quantos estão prontos e ainda não lançados.
-- 2) PDV: quando a busca não acha o produto no estoque, procura nos lotes da loja ainda não lançados
--    (o vendedor não enxerga os lotes, por isso é uma função que devolve só nome do lote, produto e quantidade).

-- 1) colunas novas no FIM da view (create or replace aceita acrescentar no fim)
create or replace view public.lotes_resumo with (security_invoker = true) as
select
  l.*,
  lj.nome as loja_nome,
  coalesce(sum(i.quantidade) filter (where i.ocorrencia is null or i.ocorrencia = 'avaria_parcial'), 0)::int as total_itens,
  count(i.id)::int as produtos_unicos,
  count(distinct i.categoria)::int as categorias,
  (select count(*) from public.pallets p where p.lote_id = l.id)::int as qtd_pallets,
  coalesce(sum(i.preco_venda * i.quantidade) filter (where i.ocorrencia is null or i.ocorrencia = 'avaria_parcial'), 0)::numeric(14,2) as valor_venda,
  coalesce(sum(i.custo_unit * i.quantidade), 0)::numeric(14,2) as valor_custo,
  count(i.id) filter (where i.status = 'pendente')::int as qtd_pendente,
  count(i.id) filter (where i.status = 'sucesso')::int as qtd_sucesso,
  count(i.id) filter (where i.status = 'similar')::int as qtd_similar,
  count(i.id) filter (where i.status = 'nao_encontrado')::int as qtd_nao_encontrado,
  count(i.id) filter (where i.status = 'aprovado')::int as qtd_aprovado,
  -- itens (linhas) que já viraram produto no estoque
  count(i.id) filter (where i.lancado_produto_id is not null)::int as itens_lancados,
  -- itens que ainda não estão no estoque (fora os que não chegaram / avaria total)
  count(i.id) filter (where i.lancado_produto_id is null and (i.ocorrencia is null or i.ocorrencia = 'avaria_parcial'))::int as itens_fora_estoque,
  -- desses, os prontos para lançar agora (aprovado e com preço de venda)
  count(i.id) filter (where i.lancado_produto_id is null and (i.ocorrencia is null or i.ocorrencia = 'avaria_parcial')
                        and i.status = 'aprovado' and coalesce(i.preco_venda, 0) > 0)::int as itens_prontos_lancar
from public.lotes l
join public.lojas lj on lj.id = l.loja_id
left join public.lote_itens i on i.lote_id = l.id
group by l.id, lj.nome;

-- 2) busca do PDV nos lotes ainda não lançados da loja
create or replace function public.produtos_em_lote_nao_lancado(_loja_id uuid, _termo text)
returns table (lote_id uuid, lote_nome text, titulo text, quantidade int, pronto boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  _t text := trim(coalesce(_termo, ''));
  _cod text := upper(regexp_replace(_t, '[^A-Za-z0-9-]', '', 'g'));
begin
  if not public.pode_ver_loja(_loja_id) then raise exception 'Sem permissão'; end if;
  if length(_t) < 2 then return; end if;
  return query
    select l.id, l.nome, i.titulo, i.quantidade, (i.status = 'aprovado' and coalesce(i.preco_venda, 0) > 0)
      from public.lote_itens i
      join public.lotes l on l.id = i.lote_id
     where l.loja_id = _loja_id
       and i.lancado_produto_id is null
       and (i.ocorrencia is null or i.ocorrencia = 'avaria_parcial')
       and (i.titulo ilike '%' || replace(replace(_t, '%', ''), '_', '') || '%'
            or (_cod <> '' and (upper(coalesce(i.sku, '')) = _cod
                                or regexp_replace(coalesce(i.codigo_barras, ''), '\D', '', 'g') = regexp_replace(_cod, '\D', '', 'g') and length(regexp_replace(_cod, '\D', '', 'g')) >= 8)))
     order by l.created_at desc, i.titulo
     limit 5;
end;
$$;
revoke all on function public.produtos_em_lote_nao_lancado(uuid, text) from public, anon;
grant execute on function public.produtos_em_lote_nao_lancado(uuid, text) to authenticated;

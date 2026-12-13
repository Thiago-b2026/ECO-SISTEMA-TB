-- Custo médio de 45% em TODOS os produtos já cadastrados (as duas lojas), pedido do dono em 13/12/2026.
--  - Produto que veio de lote com preço do Mercado Livre: custo = 45% do preço do ML.
--  - Produto avulso (ou sem preço do ML): custo = 45% do preço cadastrado (o preço de referência).
--  - Só o custo muda; o preço de venda não. Daqui para frente cada cadastro usa a margem real negociada.
--  - Cópia do custo anterior em backup.custo_produtos_20261213 (para voltar, se precisar).

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;

create table if not exists backup.custo_produtos_20261213 as
  select id, loja_id, sku, custo_unit, now() as copiado_em from public.produtos;

with base as (
  select p.id,
         coalesce((select li.preco_ml from public.lote_itens li
                    where li.lancado_produto_id = p.id and li.preco_ml > 0
                    order by li.created_at desc limit 1), p.preco_venda) as preco_base
    from public.produtos p
)
update public.produtos p
   set custo_unit = round(b.preco_base * 0.45, 2)
  from base b
 where b.id = p.id and b.preco_base > 0
   and p.custo_unit is distinct from round(b.preco_base * 0.45, 2);

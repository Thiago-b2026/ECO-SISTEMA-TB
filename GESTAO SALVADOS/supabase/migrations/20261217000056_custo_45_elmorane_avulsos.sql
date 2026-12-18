-- Correção de dados (17/12/2026, pedido do dono): produtos AVULSOS da Elmorane cadastrados depois da 0047
-- voltam para custo = 45% do preço cadastrado (44 estavam com custo igual ou maior que o preço).
-- Produtos de LOTE não mudam (o custo vem do rateio do lote). Diferença de até 1 centavo fica como está.
-- Cópia do custo anterior em backup.custo_produtos_20261217b.
create table if not exists backup.custo_produtos_20261217b as
  select p.id, p.sku, p.custo_unit, now() as copiado_em
    from public.produtos p join public.profiles pr on pr.id = p.created_by
   where pr.nome = 'ELMORANE'
     and p.lote_id is null and p.preco_venda > 0
     and not exists (select 1 from public.lote_itens li where li.lancado_produto_id = p.id)
     and p.created_at > (select max(copiado_em) from backup.custo_produtos_20261213)
     and abs(coalesce(p.custo_unit, -1) - round(p.preco_venda * 0.45, 2)) > 0.01;

update public.produtos p
   set custo_unit = round(p.preco_venda * 0.45, 2)
  from backup.custo_produtos_20261217b b
 where b.id = p.id;

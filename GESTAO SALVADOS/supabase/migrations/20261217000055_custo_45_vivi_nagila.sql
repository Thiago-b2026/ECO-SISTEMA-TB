-- Correção de dados (17/12/2026, pedido do dono): produtos AVULSOS da Viviane e da Nágila cadastrados depois da 0047
-- voltam para custo = 45% do preço cadastrado. Estavam com 50% (14/12), 40% e, desde 16/12, R$ 45,00 digitado no modo R$.
-- Diferença de até 1 centavo (arredondamento do campo %) fica como está. Só o custo muda.
-- Cópia do custo anterior em backup.custo_produtos_20261217.
create table if not exists backup.custo_produtos_20261217 as
  select p.id, p.sku, p.custo_unit, now() as copiado_em
    from public.produtos p join public.profiles pr on pr.id = p.created_by
   where pr.nome in ('VIVIANE', 'NAGILA')
     and p.lote_id is null and p.preco_venda > 0
     and p.created_at > (select max(copiado_em) from backup.custo_produtos_20261213)
     and abs(coalesce(p.custo_unit, -1) - round(p.preco_venda * 0.45, 2)) > 0.01;

update public.produtos p
   set custo_unit = round(p.preco_venda * 0.45, 2)
  from backup.custo_produtos_20261217 b
 where b.id = p.id;

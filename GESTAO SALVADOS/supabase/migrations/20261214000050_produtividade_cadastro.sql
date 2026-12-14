-- Produtividade do cadastro: quantos produtos cada usuário cadastrou por dia, em TODAS as formas de cadastro:
--   Lote (busca no ML / planilha do lote / manual)  → lote_itens.operador_id
--   Produto avulso / Planilha de produtos           → produtos.created_by (+ produtos.cadastro_origem, nova)
-- Quem não tem a ação nova "Ver produtividade de todos" vê só a própria; admin vê tudo.

-- 1) ação especial nova
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.permissoes_acoes'::regclass and contype = 'c' and conname like '%chave%' loop
    execute format('alter table public.permissoes_acoes drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'vendas.editar', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.ver_custo', 'produtos.produtividade', 'dados.exportar'));

-- 2) de onde veio o produto (avulso / planilha / lote)
alter table public.produtos add column if not exists cadastro_origem text check (cadastro_origem in ('avulso', 'planilha', 'lote'));
update public.produtos set cadastro_origem = 'lote' where cadastro_origem is null and lote_id is not null;
-- antigos sem marca: planilha = vários produtos do mesmo usuário com menos de 5 segundos de diferença; o resto, avulso
update public.produtos p set cadastro_origem = 'planilha'
 where p.cadastro_origem is null and p.lote_id is null
   and exists (select 1 from public.produtos q
                where q.id <> p.id and q.lote_id is null and q.created_by is not distinct from p.created_by and q.loja_id = p.loja_id
                  and abs(extract(epoch from q.created_at - p.created_at)) < 5);
update public.produtos set cadastro_origem = 'avulso' where cadastro_origem is null and lote_id is null;

-- 3) criar_produto passa a receber a forma (avulso ou planilha). Mesmo corpo da migration 032 + _forma.
drop function if exists public.criar_produto(uuid, text, numeric, numeric, text, text, numeric, text);
create function public.criar_produto(_loja_id uuid, _titulo text, _preco numeric, _quantidade numeric,
  _codigo_barras text default null, _categoria text default null, _custo numeric default null, _grade text default 'A',
  _forma text default 'avulso')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  _pid uuid;
  _ean text := nullif(regexp_replace(coalesce(_codigo_barras, ''), '\D', '', 'g'), '');
  _dup public.produtos;
  _f text := case when _forma = 'planilha' then 'planilha' else 'avulso' end;
begin
  if not (public.pode_estoque() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'; end if;
  if coalesce(trim(_titulo), '') = '' or _preco is null or _preco < 0 then raise exception 'Título e preço são obrigatórios'; end if;
  if _ean is not null and length(_ean) >= 8 then
    select * into _dup from public.produtos
     where loja_id = _loja_id and ativo and regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g') = _ean limit 1;
    if found then raise exception 'Produto já cadastrado nesta loja (% · %), mesmo código de barras. Dê entrada no existente.', _dup.sku, _dup.titulo; end if;
  end if;
  select * into _dup from public.produtos
   where loja_id = _loja_id and ativo and public.normalizar_nome(titulo) = public.normalizar_nome(_titulo) limit 1;
  if found then raise exception 'Produto já cadastrado nesta loja (% · %), mesmo nome. Dê entrada no existente ou mude o nome.', _dup.sku, _dup.titulo; end if;

  insert into public.produtos (loja_id, sku, titulo, preco_venda, codigo_barras, categoria, custo_unit, grade, cadastro_origem)
  values (_loja_id, 'A' || nextval('public.produtos_sku_seq'), trim(_titulo), _preco, _ean, _categoria, _custo,
          coalesce(nullif(upper(trim(_grade)), ''), 'A'), _f)
  returning id into _pid;
  if coalesce(_quantidade, 0) > 0 then
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_loja_id, _pid, 'entrada', _quantidade, _custo, case when _f = 'planilha' then 'Cadastro por planilha' else 'Cadastro avulso' end);
  end if;
  return _pid;
end;
$$;
revoke all on function public.criar_produto(uuid, text, numeric, numeric, text, text, numeric, text, text) from public, anon;
grant execute on function public.criar_produto(uuid, text, numeric, numeric, text, text, numeric, text, text) to authenticated;

-- 4) relatório: uma linha por dia × usuário × forma de cadastro
create or replace function public.pode_ver_produtividade(_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select _user is not null and (
    exists (select 1 from public.user_roles r where r.user_id = _user and r.role = 'admin')
    or exists (select 1 from public.permissoes_acoes a where a.user_id = _user and a.chave = 'produtos.produtividade' and a.permitido)
  );
$$;

create or replace function public.produtividade_cadastro(_de date, _ate date, _loja_id uuid default null)
returns table (dia date, user_id uuid, usuario text, forma text, produtos bigint, unidades numeric)
language sql stable security definer set search_path = public as $$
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
     where p.lote_id is null and (_loja_id is null or p.loja_id = _loja_id) and public.pode_ver_loja(p.loja_id)
       and (p.created_at at time zone 'America/Sao_Paulo')::date between _de and _ate
  )
  select b.dia, b.uid, coalesce(pr.nome, '(sem usuário)'), b.forma, count(*), sum(b.qtd)
    from base b left join public.profiles pr on pr.id = b.uid
   where auth.uid() is not null and (public.pode_ver_produtividade(auth.uid()) or b.uid = auth.uid())
   group by 1, 2, 3, 4
   order by 1 desc, 3, 4;
$$;
revoke all on function public.pode_ver_produtividade(uuid) from public, anon;
revoke all on function public.produtividade_cadastro(date, date, uuid) from public, anon;
grant execute on function public.pode_ver_produtividade(uuid) to authenticated;
grant execute on function public.produtividade_cadastro(date, date, uuid) to authenticated;

-- Janela Estoque do produto: inativar com regra e balanço seguro.
--  - Ação especial nova 'produtos.inativar' (desligada até o admin marcar; admin sempre pode). Quem é gerente hoje já fica com ela.
--  - Produto com estoque (ou com transferência a caminho) não pode ser inativado: o banco recusa.
--  - balanco_estoque: informa o CONTADO e o banco calcula a diferença; se o estoque mudou enquanto contava, avisa e não grava.

alter table public.permissoes_acoes drop constraint if exists permissoes_acoes_chave_check;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'vendas.editar', 'vendas.editar_hora', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.inativar', 'produtos.ver_custo', 'produtos.produtividade', 'dados.exportar'));

-- gerente já podia inativar: continua podendo
insert into public.permissoes_acoes (user_id, chave, permitido)
select ur.user_id, 'produtos.inativar', true from public.user_roles ur
 where ur.role = 'gerente'
   and not exists (select 1 from public.permissoes_acoes a where a.user_id = ur.user_id and a.chave = 'produtos.inativar');

create or replace function public.pode_inativar_produto()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.pode_estoque()
          and exists (select 1 from public.permissoes_acoes a
                       where a.user_id = auth.uid() and a.chave = 'produtos.inativar' and a.permitido));
$$;
revoke all on function public.pode_inativar_produto() from public, anon;
grant execute on function public.pode_inativar_produto() to authenticated;

create or replace function public.trava_inativar_produto()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.pode_inativar_produto() then
    raise exception 'Sem permissão para inativar ou reativar produto.';
  end if;
  if not new.ativo then
    if new.estoque_atual <> 0 then
      raise exception 'Não pode inativar: ainda tem % em estoque. Faça o balanço e zere antes.', trim_scale(new.estoque_atual);
    end if;
    if exists (select 1 from public.transferencia_itens ti join public.transferencias t on t.id = ti.transferencia_id
                where ti.produto_id = new.id and t.status = 'em_transito') then
      raise exception 'Não pode inativar: tem transferência a caminho com este produto. Espere a outra loja receber.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_trava_inativar_produto on public.produtos;
create trigger trg_trava_inativar_produto before update of ativo on public.produtos
  for each row when (old.ativo is distinct from new.ativo) execute function public.trava_inativar_produto();

create or replace function public.balanco_estoque(_produto_id uuid, _contado numeric, _esperado numeric, _motivo text default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare _p public.produtos;
begin
  if not (public.pode_estoque() and public.permite_acao('produtos.ajustar_estoque')) then raise exception 'Sem permissão para fazer balanço.'; end if;
  if _contado is null or _contado < 0 then raise exception 'Informe a quantidade contada (0 ou mais).'; end if;
  select * into _p from public.produtos where id = _produto_id for update;
  if not found or not public.pode_ver_loja(_p.loja_id) then raise exception 'Produto não encontrado'; end if;
  if _p.estoque_atual is distinct from _esperado then
    raise exception 'O estoque mudou de % para % enquanto você contava (teve venda ou entrada). Confira e faça o balanço de novo.', trim_scale(_esperado), trim_scale(_p.estoque_atual);
  end if;
  if _contado = _p.estoque_atual then return _p.estoque_atual; end if;
  insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
  values (_p.loja_id, _p.id, 'ajuste', _contado - _p.estoque_atual, _p.custo_unit, coalesce(nullif(trim(_motivo), ''), 'Balanço (contagem do estoque)'));
  return _contado;
end $$;
revoke all on function public.balanco_estoque(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.balanco_estoque(uuid, numeric, numeric, text) to authenticated;

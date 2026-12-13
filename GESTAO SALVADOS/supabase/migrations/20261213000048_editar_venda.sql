-- Editar a data/hora e a forma de pagamento de uma venda, sem precisar cancelar.
--  - Ação especial nova 'vendas.editar' (desligada até o admin marcar; admin sempre pode).
--  - editar_venda(): mesma conferência da finalizar_venda (pagamento cobre o total; troco só do dinheiro).
--    Itens, valores e estoque NÃO mudam. Motivo obrigatório. Data não pode ser no futuro.
--  - Se a venda é de um caixa já FECHADO e o dinheiro mudou, recalcula o "esperado" e a diferença desse caixa.
--  - Histórico em vendas_edicoes (antes/depois, quem, quando, motivo), além da auditoria de sempre.

do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.permissoes_acoes'::regclass and contype = 'c' and conname like '%chave%' loop
    execute format('alter table public.permissoes_acoes drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'vendas.editar', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.ver_custo', 'dados.exportar'));

create table if not exists public.vendas_edicoes (
  id          uuid primary key default gen_random_uuid(),
  venda_id    uuid not null references public.vendas(id) on delete cascade,
  user_id     uuid not null references auth.users(id),
  antes       jsonb not null,
  depois      jsonb not null,
  motivo      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists vendas_edicoes_venda on public.vendas_edicoes (venda_id);
alter table public.vendas_edicoes enable row level security;
drop policy if exists "vendas_edicoes: ver" on public.vendas_edicoes;
create policy "vendas_edicoes: ver" on public.vendas_edicoes for select to authenticated
  using (exists (select 1 from public.vendas v where v.id = venda_id and public.pode_ver_loja(v.loja_id)));
revoke insert, update, delete on public.vendas_edicoes from authenticated, anon;
grant select on public.vendas_edicoes to authenticated;

create or replace function public.pode_editar_venda(_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select _user is not null and (
    exists (select 1 from public.user_roles r where r.user_id = _user and r.role = 'admin')
    or exists (select 1 from public.permissoes_acoes a where a.user_id = _user and a.chave = 'vendas.editar' and a.permitido)
  );
$$;

create or replace function public.editar_venda(_venda_id uuid, _data_venda timestamptz, _pagamentos jsonb, _motivo text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v public.vendas; cx public.caixas;
  _antes jsonb; _depois jsonb; _pg jsonb;
  _pago numeric := 0; _dinheiro numeric := 0; _troco numeric; _din_antes numeric; _din_depois numeric;
  _mudou_data boolean; _mudou_pag boolean;
begin
  if not public.pode_editar_venda(auth.uid()) then raise exception 'Sem permissão para editar venda.'; end if;
  select * into v from public.vendas where id = _venda_id for update;
  if not found or not public.pode_ver_loja(v.loja_id) then raise exception 'Venda não encontrada.'; end if;
  if v.status <> 'finalizada' then raise exception 'Venda cancelada não pode ser editada.'; end if;
  if coalesce(trim(_motivo), '') = '' then raise exception 'Informe o motivo da alteração.'; end if;
  if _data_venda is null then raise exception 'Informe a data e a hora.'; end if;
  if _data_venda > now() + interval '5 minutes' then raise exception 'A data da venda não pode ser no futuro.'; end if;

  _antes := jsonb_build_object('data_venda', v.data_venda, 'pagamentos',
    coalesce((select jsonb_agg(jsonb_build_object('forma', p.forma, 'valor', p.valor, 'troco', p.troco, 'meio_id', p.meio_id) order by p.valor desc)
                from public.venda_pagamentos p where p.venda_id = v.id), '[]'));
  _din_antes := coalesce((select sum(valor - troco) from public.venda_pagamentos where venda_id = v.id and forma = 'dinheiro'), 0);
  _mudou_data := _data_venda is distinct from v.data_venda;
  _mudou_pag := _pagamentos is not null and jsonb_array_length(_pagamentos) > 0;

  if _mudou_pag then
    for _pg in select * from jsonb_array_elements(_pagamentos) loop
      if coalesce((_pg->>'valor')::numeric, 0) <= 0 then raise exception 'Valor de pagamento inválido.'; end if;
      _pago := _pago + (_pg->>'valor')::numeric;
      if _pg->>'forma' = 'dinheiro' then _dinheiro := _dinheiro + (_pg->>'valor')::numeric; end if;
    end loop;
    if _pago < v.total then raise exception 'Pagamento (R$ %) menor que o total da venda (R$ %).', replace(_pago::text, '.', ','), replace(v.total::text, '.', ','); end if;
    _troco := _pago - v.total;
    if _troco > _dinheiro then raise exception 'Troco só pode sair de pagamento em dinheiro.'; end if;
    delete from public.venda_pagamentos where venda_id = v.id;
    for _pg in select * from jsonb_array_elements(_pagamentos) loop
      insert into public.venda_pagamentos (venda_id, forma, valor, troco, meio_id)
      values (v.id, (_pg->>'forma')::public.forma_pagamento, (_pg->>'valor')::numeric,
              case when _pg->>'forma' = 'dinheiro' and _troco > 0 then least(_troco, (_pg->>'valor')::numeric) else 0 end,
              nullif(_pg->>'meio_id', '')::uuid);
      if _pg->>'forma' = 'dinheiro' then _troco := greatest(_troco - (_pg->>'valor')::numeric, 0); end if;
    end loop;
  end if;

  if _mudou_data then
    update public.vendas set data_venda = _data_venda, data_suspeita = false, motivo_data_suspeita = null where id = v.id;
  end if;

  -- caixa já fechado e o dinheiro da gaveta mudou: refaz a conferência daquele caixa
  _din_depois := coalesce((select sum(valor - troco) from public.venda_pagamentos where venda_id = v.id and forma = 'dinheiro'), 0);
  if v.caixa_id is not null and _din_depois <> _din_antes then
    select * into cx from public.caixas where id = v.caixa_id for update;
    if found and cx.status = 'fechado' then
      update public.caixas set valor_esperado = public.caixa_esperado(cx.id),
                               diferenca = cx.valor_informado - public.caixa_esperado(cx.id)
       where id = cx.id;
    end if;
  end if;

  _depois := jsonb_build_object('data_venda', _data_venda, 'pagamentos',
    coalesce((select jsonb_agg(jsonb_build_object('forma', p.forma, 'valor', p.valor, 'troco', p.troco, 'meio_id', p.meio_id) order by p.valor desc)
                from public.venda_pagamentos p where p.venda_id = v.id), '[]'));
  if _antes = _depois then raise exception 'Nada mudou.'; end if;
  insert into public.vendas_edicoes (venda_id, user_id, antes, depois, motivo) values (v.id, auth.uid(), _antes, _depois, trim(_motivo));
  return 'Venda nº ' || v.numero || ' alterada.';
end $$;

revoke all on function public.pode_editar_venda(uuid) from public, anon;
revoke all on function public.editar_venda(uuid, timestamptz, jsonb, text) from public, anon;
grant execute on function public.pode_editar_venda(uuid) to authenticated;
grant execute on function public.editar_venda(uuid, timestamptz, jsonb, text) to authenticated;

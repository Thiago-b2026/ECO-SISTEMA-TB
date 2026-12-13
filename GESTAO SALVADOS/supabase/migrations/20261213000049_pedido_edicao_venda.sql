-- Quem NÃO tem "Editar data e pagamento da venda" pode PEDIR a alteração (como no desconto):
--  - pedir_edicao_venda(): guarda o que a pessoa quer mudar (data/hora, pagamentos, motivo). Vale 15 minutos.
--  - Quem tem a permissão (ou o admin) aprova ou nega: no próprio computador de quem pediu (login e senha dele)
--    ou pelo aviso na tela. Ao aprovar, a alteração é aplicada na hora (mesmas regras da editar_venda).
--  - Ninguém aprova o próprio pedido. Histórico em vendas_edicoes com quem pediu e quem autorizou.

alter table public.vendas_edicoes add column if not exists autorizado_por uuid references auth.users(id);

create table if not exists public.pedidos_edicao_venda (
  id             uuid primary key default gen_random_uuid(),
  venda_id       uuid not null references public.vendas(id) on delete cascade,
  loja_id        uuid not null references public.lojas(id),
  solicitante    uuid not null references auth.users(id),
  data_venda     timestamptz not null,
  pagamentos     jsonb,
  motivo         text not null,
  status         text not null default 'pendente' check (status in ('pendente', 'aprovado', 'negado', 'cancelado')),
  modo           text check (modo in ('senha', 'remoto')),
  autorizador    uuid references auth.users(id),
  respondido_em  timestamptz,
  erro           text,
  expira_em      timestamptz not null default now() + interval '15 minutes',
  created_at     timestamptz not null default now()
);
create index if not exists pedidos_edicao_venda_pend on public.pedidos_edicao_venda (status, expira_em);
alter table public.pedidos_edicao_venda enable row level security;
drop policy if exists "pedidos_edicao: ver" on public.pedidos_edicao_venda;
create policy "pedidos_edicao: ver" on public.pedidos_edicao_venda for select to authenticated
  using (solicitante = auth.uid() or (public.pode_editar_venda() and public.pode_ver_loja(loja_id)));
revoke insert, update, delete on public.pedidos_edicao_venda from authenticated, anon;
grant select on public.pedidos_edicao_venda to authenticated;

-- O miolo da alteração (sem checar permissão: quem chama já checou). _quem = quem pediu; _autorizou = quem liberou.
create or replace function public._aplicar_edicao_venda(_venda_id uuid, _data_venda timestamptz, _pagamentos jsonb, _motivo text, _quem uuid, _autorizou uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v public.vendas; cx public.caixas;
  _antes jsonb; _depois jsonb; _pg jsonb;
  _pago numeric := 0; _dinheiro numeric := 0; _troco numeric; _din_antes numeric; _din_depois numeric;
begin
  select * into v from public.vendas where id = _venda_id for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if v.status <> 'finalizada' then raise exception 'Venda cancelada não pode ser editada.'; end if;
  if coalesce(trim(_motivo), '') = '' then raise exception 'Informe o motivo da alteração.'; end if;
  if _data_venda is null then raise exception 'Informe a data e a hora.'; end if;
  if _data_venda > now() + interval '5 minutes' then raise exception 'A data da venda não pode ser no futuro.'; end if;

  _antes := jsonb_build_object('data_venda', v.data_venda, 'pagamentos',
    coalesce((select jsonb_agg(jsonb_build_object('forma', p.forma, 'valor', p.valor, 'troco', p.troco, 'meio_id', p.meio_id) order by p.valor desc)
                from public.venda_pagamentos p where p.venda_id = v.id), '[]'));
  _din_antes := coalesce((select sum(valor - troco) from public.venda_pagamentos where venda_id = v.id and forma = 'dinheiro'), 0);

  if _pagamentos is not null and jsonb_array_length(_pagamentos) > 0 then
    for _pg in select * from jsonb_array_elements(_pagamentos) loop
      if coalesce((_pg->>'valor')::numeric, 0) <= 0 then raise exception 'Valor de pagamento inválido.'; end if;
      _pago := _pago + (_pg->>'valor')::numeric;
      if _pg->>'forma' = 'dinheiro' then _dinheiro := _dinheiro + (_pg->>'valor')::numeric; end if;
    end loop;
    if _pago < v.total then
      raise exception 'Pagamento (R$ %) menor que o total da venda (R$ %).', replace(_pago::text, '.', ','), replace(v.total::text, '.', ',');
    end if;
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

  if _data_venda is distinct from v.data_venda then
    update public.vendas set data_venda = _data_venda, data_suspeita = false, motivo_data_suspeita = null where id = v.id;
  end if;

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
  insert into public.vendas_edicoes (venda_id, user_id, antes, depois, motivo, autorizado_por)
  values (v.id, _quem, _antes, _depois, trim(_motivo), _autorizou);
  return 'Venda nº ' || v.numero || ' alterada.';
end $$;
revoke all on function public._aplicar_edicao_venda(uuid, timestamptz, jsonb, text, uuid, uuid) from public, anon, authenticated;

-- editar direto (quem tem a permissão) passa a usar o mesmo miolo
create or replace function public.editar_venda(_venda_id uuid, _data_venda timestamptz, _pagamentos jsonb, _motivo text)
returns text language plpgsql security definer set search_path = public as $$
declare _loja uuid;
begin
  if not public.pode_editar_venda(auth.uid()) then raise exception 'Sem permissão para editar venda.'; end if;
  select loja_id into _loja from public.vendas where id = _venda_id;
  if _loja is null or not public.pode_ver_loja(_loja) then raise exception 'Venda não encontrada.'; end if;
  return public._aplicar_edicao_venda(_venda_id, _data_venda, _pagamentos, _motivo, auth.uid(), null);
end $$;

create or replace function public.pedir_edicao_venda(_venda_id uuid, _data_venda timestamptz, _pagamentos jsonb, _motivo text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v public.vendas; _id uuid; _pg jsonb; _pago numeric := 0; _din numeric := 0;
begin
  if auth.uid() is null then raise exception 'Entre no sistema.'; end if;
  select * into v from public.vendas where id = _venda_id;
  if not found or not public.pode_ver_loja(v.loja_id) then raise exception 'Venda não encontrada.'; end if;
  if v.status <> 'finalizada' then raise exception 'Venda cancelada não pode ser editada.'; end if;
  if coalesce(trim(_motivo), '') = '' then raise exception 'Informe o motivo da alteração.'; end if;
  if _data_venda is null or _data_venda > now() + interval '5 minutes' then raise exception 'A data da venda não pode ser no futuro.'; end if;
  -- confere o pagamento já no pedido (para não aprovarem algo que vai dar erro)
  if _pagamentos is not null and jsonb_array_length(_pagamentos) > 0 then
    for _pg in select * from jsonb_array_elements(_pagamentos) loop
      if coalesce((_pg->>'valor')::numeric, 0) <= 0 then raise exception 'Valor de pagamento inválido.'; end if;
      _pago := _pago + (_pg->>'valor')::numeric;
      if _pg->>'forma' = 'dinheiro' then _din := _din + (_pg->>'valor')::numeric; end if;
    end loop;
    if _pago < v.total then raise exception 'Pagamento menor que o total da venda.'; end if;
    if _pago - v.total > _din then raise exception 'Troco só pode sair de pagamento em dinheiro.'; end if;
  end if;
  update public.pedidos_edicao_venda set status = 'cancelado'
   where solicitante = auth.uid() and venda_id = _venda_id and status = 'pendente';
  insert into public.pedidos_edicao_venda (venda_id, loja_id, solicitante, data_venda, pagamentos, motivo)
  values (_venda_id, v.loja_id, auth.uid(), _data_venda, _pagamentos, trim(_motivo))
  returning id into _id;
  return _id;
end $$;

create or replace function public.responder_edicao_venda(_id uuid, _aprovar boolean, _modo text default 'remoto')
returns text language plpgsql security definer set search_path = public as $$
declare pe public.pedidos_edicao_venda; _msg text;
begin
  if not public.pode_editar_venda(auth.uid()) then raise exception 'Este usuário não tem permissão para autorizar alteração de venda.'; end if;
  select * into pe from public.pedidos_edicao_venda where id = _id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if pe.status <> 'pendente' then raise exception 'Este pedido já foi respondido ou cancelado.'; end if;
  if pe.expira_em < now() then raise exception 'O pedido venceu (15 minutos). Peça de novo.'; end if;
  if pe.solicitante = auth.uid() then raise exception 'Ninguém autoriza o próprio pedido.'; end if;
  if not public.pode_ver_loja(pe.loja_id) then raise exception 'Sem acesso à loja deste pedido.'; end if;
  if not _aprovar then
    update public.pedidos_edicao_venda set status = 'negado', autorizador = auth.uid(), respondido_em = now(),
           modo = case when _modo = 'senha' then 'senha' else 'remoto' end where id = _id;
    return 'negado';
  end if;
  _msg := public._aplicar_edicao_venda(pe.venda_id, pe.data_venda, pe.pagamentos, pe.motivo, pe.solicitante, auth.uid());
  update public.pedidos_edicao_venda set status = 'aprovado', autorizador = auth.uid(), respondido_em = now(),
         modo = case when _modo = 'senha' then 'senha' else 'remoto' end where id = _id;
  return _msg;
end $$;

create or replace function public.cancelar_pedido_edicao_venda(_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.pedidos_edicao_venda set status = 'cancelado' where id = _id and solicitante = auth.uid() and status = 'pendente';
$$;

-- Avisos para quem autoriza: pedidos pendentes (com a venda como está e como vai ficar)
create or replace function public.pedidos_edicao_venda_painel()
returns table (id uuid, loja_nome text, solicitante_nome text, venda_numero bigint, venda_total numeric,
               data_atual timestamptz, pagamentos_atuais jsonb, data_nova timestamptz, pagamentos_novos jsonb,
               motivo text, expira_em timestamptz)
language sql stable security definer set search_path = public as $$
  select pe.id, l.nome, ps.nome, v.numero, v.total, v.data_venda,
         coalesce((select jsonb_agg(jsonb_build_object('forma', p.forma, 'valor', p.valor) order by p.valor desc)
                     from public.venda_pagamentos p where p.venda_id = v.id), '[]'),
         pe.data_venda, pe.pagamentos, pe.motivo, pe.expira_em
    from public.pedidos_edicao_venda pe
    join public.vendas v on v.id = pe.venda_id
    join public.lojas l on l.id = pe.loja_id
    left join public.profiles ps on ps.id = pe.solicitante
   where pe.status = 'pendente' and pe.expira_em > now() and pe.solicitante <> auth.uid()
     and public.pode_editar_venda(auth.uid()) and public.pode_ver_loja(pe.loja_id)
   order by pe.created_at
   limit 20;
$$;

revoke all on function public.pedir_edicao_venda(uuid, timestamptz, jsonb, text) from public, anon;
revoke all on function public.responder_edicao_venda(uuid, boolean, text) from public, anon;
revoke all on function public.cancelar_pedido_edicao_venda(uuid) from public, anon;
revoke all on function public.pedidos_edicao_venda_painel() from public, anon;
grant execute on function public.pedir_edicao_venda(uuid, timestamptz, jsonb, text) to authenticated;
grant execute on function public.responder_edicao_venda(uuid, boolean, text) to authenticated;
grant execute on function public.cancelar_pedido_edicao_venda(uuid) to authenticated;
grant execute on function public.pedidos_edicao_venda_painel() to authenticated;

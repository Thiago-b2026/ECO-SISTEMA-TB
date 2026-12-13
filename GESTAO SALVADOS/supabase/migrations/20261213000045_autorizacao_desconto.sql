-- Autorização de desconto acima do limite do vendedor.
--  - O vendedor pede no PDV (pedir_autorizacao_desconto). Quem autoriza aprova de dois jeitos:
--      a) no próprio caixa, digitando o login e a senha dele (o PDV abre uma sessão só para essa resposta);
--      b) à distância: o pedido fica pendente e aparece para quem pode autorizar, em qualquer tela.
--  - Quem pode autorizar: admin ou quem tem a ação nova 'vendas.autorizar_desconto' (desligada até o admin marcar),
--    e só até o PRÓPRIO limite de desconto. Ninguém autoriza o próprio pedido.
--  - A autorização vale para UMA venda do mesmo vendedor e loja, até o % aprovado, por 15 minutos.
--    A trava do banco (trava_limite_desconto) aceita a venda e marca a autorização como usada.

-- 1) ação especial nova no editor de permissões
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.permissoes_acoes'::regclass and contype = 'c' and conname like '%chave%' loop
    execute format('alter table public.permissoes_acoes drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.ver_custo', 'dados.exportar'));

-- 2) pedidos de autorização
create table if not exists public.autorizacoes_desconto (
  id                 uuid primary key default gen_random_uuid(),
  loja_id            uuid not null references public.lojas(id),
  solicitante        uuid not null references auth.users(id),
  valor_bruto        numeric(12,2) not null check (valor_bruto > 0),
  desconto           numeric(12,2) not null check (desconto > 0),
  pct_pedido         numeric(5,2) not null,
  limite_solicitante numeric(5,2) not null,
  observacao         text,
  status             text not null default 'pendente' check (status in ('pendente', 'aprovada', 'negada', 'usada', 'cancelada')),
  modo               text check (modo in ('senha', 'remoto')),
  autorizador        uuid references auth.users(id),
  pct_autorizado     numeric(5,2),
  respondido_em      timestamptz,
  expira_em          timestamptz not null default now() + interval '15 minutes',
  venda_id           uuid references public.vendas(id),
  usado_em           timestamptz,
  created_at         timestamptz not null default now()
);
create index if not exists autorizacoes_desconto_pend on public.autorizacoes_desconto (status, expira_em);
create index if not exists autorizacoes_desconto_solic on public.autorizacoes_desconto (solicitante, status);
alter table public.autorizacoes_desconto enable row level security;

create or replace function public.pode_autorizar_desconto(_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select _user is not null and (
    exists (select 1 from public.user_roles r where r.user_id = _user and r.role = 'admin')
    or exists (select 1 from public.permissoes_acoes a where a.user_id = _user and a.chave = 'vendas.autorizar_desconto' and a.permitido)
  );
$$;

drop policy if exists "autorizacoes: ver" on public.autorizacoes_desconto;
create policy "autorizacoes: ver" on public.autorizacoes_desconto for select to authenticated
  using (solicitante = auth.uid() or (public.pode_autorizar_desconto() and public.pode_ver_loja(loja_id)));
-- gravação só pelas funções abaixo
revoke insert, update, delete on public.autorizacoes_desconto from authenticated, anon;
grant select on public.autorizacoes_desconto to authenticated;

-- 3) vendedor pede (cancela o pedido anterior dele que ainda estava aberto)
create or replace function public.pedir_autorizacao_desconto(_loja_id uuid, _valor_bruto numeric, _desconto numeric, _obs text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _pct numeric; _lim numeric; _id uuid;
begin
  if auth.uid() is null then raise exception 'Entre no sistema.'; end if;
  if not public.pode_ver_loja(_loja_id) then raise exception 'Sem acesso a esta loja.'; end if;
  if coalesce(_valor_bruto, 0) <= 0 or coalesce(_desconto, 0) <= 0 then raise exception 'Informe o desconto.'; end if;
  _pct := round(_desconto / _valor_bruto * 100, 2);
  _lim := public.limite_desconto_pct(auth.uid());
  if _pct <= _lim then raise exception 'Esse desconto está dentro do seu limite; não precisa de autorização.'; end if;
  update public.autorizacoes_desconto set status = 'cancelada'
   where solicitante = auth.uid() and status in ('pendente', 'aprovada') and venda_id is null;
  insert into public.autorizacoes_desconto (loja_id, solicitante, valor_bruto, desconto, pct_pedido, limite_solicitante, observacao)
  values (_loja_id, auth.uid(), round(_valor_bruto, 2), round(_desconto, 2), _pct, _lim, nullif(trim(coalesce(_obs, '')), ''))
  returning id into _id;
  return _id;
end $$;

-- 4) quem autoriza responde (aprovar ou negar)
create or replace function public.responder_autorizacao_desconto(_id uuid, _aprovar boolean, _modo text default 'remoto')
returns text language plpgsql security definer set search_path = public as $$
declare a public.autorizacoes_desconto; _lim numeric;
begin
  if not public.pode_autorizar_desconto(auth.uid()) then
    raise exception 'Este usuário não tem permissão para autorizar desconto.';
  end if;
  select * into a from public.autorizacoes_desconto where id = _id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if a.status <> 'pendente' then raise exception 'Este pedido já foi respondido ou cancelado.'; end if;
  if a.expira_em < now() then raise exception 'O pedido venceu (15 minutos). Peça de novo.'; end if;
  if a.solicitante = auth.uid() then raise exception 'Ninguém autoriza o próprio pedido.'; end if;
  if not public.pode_ver_loja(a.loja_id) then raise exception 'Sem acesso à loja deste pedido.'; end if;
  if _aprovar then
    _lim := public.limite_desconto_pct(auth.uid());
    if a.pct_pedido > _lim then
      raise exception '%', format('Seu limite para autorizar é %s%%; o pedido é de %s%%.',
        replace(rtrim(rtrim(_lim::text, '0'), '.'), '.', ','), replace(rtrim(rtrim(a.pct_pedido::text, '0'), '.'), '.', ','));
    end if;
  end if;
  update public.autorizacoes_desconto
     set status = case when _aprovar then 'aprovada' else 'negada' end,
         autorizador = auth.uid(),
         pct_autorizado = case when _aprovar then a.pct_pedido end,
         modo = case when _modo = 'senha' then 'senha' else 'remoto' end,
         respondido_em = now(),
         expira_em = case when _aprovar then now() + interval '15 minutes' else a.expira_em end
   where id = _id;
  return case when _aprovar then 'aprovada' else 'negada' end;
end $$;

-- 5) vendedor desiste do pedido
create or replace function public.cancelar_autorizacao_desconto(_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.autorizacoes_desconto set status = 'cancelada'
   where id = _id and solicitante = auth.uid() and status in ('pendente', 'aprovada') and venda_id is null;
$$;

-- 6) lista para quem autoriza (pendentes e as últimas respondidas), com o nome de quem pediu e da loja
create or replace function public.autorizacoes_desconto_painel()
returns table (id uuid, loja_nome text, solicitante_nome text, autorizador_nome text, valor_bruto numeric, desconto numeric,
               pct_pedido numeric, limite_solicitante numeric, observacao text, status text, modo text,
               created_at timestamptz, respondido_em timestamptz, expira_em timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, l.nome, ps.nome, pa.nome, a.valor_bruto, a.desconto, a.pct_pedido, a.limite_solicitante, a.observacao,
         case when a.status in ('pendente', 'aprovada') and a.expira_em < now() then 'vencida' else a.status end,
         a.modo, a.created_at, a.respondido_em, a.expira_em
    from public.autorizacoes_desconto a
    join public.lojas l on l.id = a.loja_id
    left join public.profiles ps on ps.id = a.solicitante
    left join public.profiles pa on pa.id = a.autorizador
   where public.pode_autorizar_desconto(auth.uid()) and public.pode_ver_loja(a.loja_id)
     and a.created_at > now() - interval '7 days'
   order by (a.status = 'pendente' and a.expira_em > now()) desc, a.created_at desc
   limit 60;
$$;

-- 7) a trava da venda aceita o desconto autorizado (e marca a autorização como usada)
create or replace function public.trava_limite_desconto()
returns trigger language plpgsql security definer set search_path = public as $$
declare _bruto numeric; _desc numeric; _lim numeric; _pct numeric; _aut uuid;
begin
  if auth.uid() is null or coalesce(new.origem, 'pdv') = 'legado' then return null; end if;
  select coalesce(sum(i.preco_unit * i.quantidade), 0), coalesce(sum(i.desconto), 0)
    into _bruto, _desc
    from public.venda_itens i where i.venda_id = new.id;
  _desc := _desc + coalesce(new.desconto, 0);
  if _desc <= 0 or _bruto <= 0 then return null; end if;
  _lim := public.limite_desconto_pct(auth.uid());
  _pct := round(_desc / _bruto * 100, 2);
  if _pct > _lim then
    select a.id into _aut from public.autorizacoes_desconto a
     where a.solicitante = auth.uid() and a.loja_id = new.loja_id and a.status = 'aprovada'
       and a.venda_id is null and a.expira_em > now() and a.pct_autorizado >= _pct
     order by a.respondido_em desc limit 1 for update;
    if _aut is not null then
      update public.autorizacoes_desconto set status = 'usada', venda_id = new.id, usado_em = now() where id = _aut;
      return null;
    end if;
    if _lim = 0 then
      raise exception 'Sem permissão para dar desconto. Peça a um gerente.';
    end if;
    raise exception '%', format('Desconto de %s%% passa do seu limite de %s%%. Peça autorização.',
      replace(rtrim(rtrim(_pct::text, '0'), '.'), '.', ','), replace(rtrim(rtrim(_lim::text, '0'), '.'), '.', ','));
  end if;
  return null;
end $$;

revoke all on function public.pode_autorizar_desconto(uuid) from public, anon;
revoke all on function public.pedir_autorizacao_desconto(uuid, numeric, numeric, text) from public, anon;
revoke all on function public.responder_autorizacao_desconto(uuid, boolean, text) from public, anon;
revoke all on function public.cancelar_autorizacao_desconto(uuid) from public, anon;
revoke all on function public.autorizacoes_desconto_painel() from public, anon;
grant execute on function public.pode_autorizar_desconto(uuid) to authenticated;
grant execute on function public.pedir_autorizacao_desconto(uuid, numeric, numeric, text) to authenticated;
grant execute on function public.responder_autorizacao_desconto(uuid, boolean, text) to authenticated;
grant execute on function public.cancelar_autorizacao_desconto(uuid) to authenticated;
grant execute on function public.autorizacoes_desconto_painel() to authenticated;

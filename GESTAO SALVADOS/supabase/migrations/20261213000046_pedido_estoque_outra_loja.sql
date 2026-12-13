-- Produto sem estoque no PDV: mostra quanto tem nas OUTRAS lojas e deixa o vendedor pedir a transferência.
--  - estoque_outras_lojas(_loja_id, _termo): busca nas outras lojas ativas (nome parecido ou mesmo código de barras).
--    O SKU NÃO é usado: cada loja tem a sua sequência e o mesmo SKU pode ser outro produto.
--  - pedidos_estoque: o pedido do vendedor. Quem cuida do estoque da loja que TEM o produto (admin, gerente ou estoquista
--    com acesso a ela) vê o aviso e responde: Transferir (cria a transferência de verdade, via enviar_transferencia)
--    ou Negar — só quem tem a permissão "Transferências" (tela pdv.transferencias). A loja que pediu confirma o recebimento em Estoque → Transferências, como sempre.

create or replace function public.estoque_outras_lojas(_loja_id uuid, _termo text)
returns table (loja_id uuid, loja_nome text, produto_id uuid, titulo text, codigo_barras text, estoque numeric, preco_venda numeric)
language sql stable security definer set search_path = public as $$
  with t as (
    select trim(coalesce(_termo, '')) as termo, regexp_replace(coalesce(_termo, ''), '\D', '', 'g') as digitos
  )
  select p.loja_id, l.nome, p.id, p.titulo, p.codigo_barras, p.estoque_atual, p.preco_venda
    from public.produtos p
    join public.lojas l on l.id = p.loja_id and l.ativo
    cross join t
   where public.pode_ver_loja(_loja_id)
     and p.loja_id <> _loja_id
     and p.ativo and p.estoque_atual > 0
     and length(t.termo) >= 2
     and (p.titulo ilike '%' || replace(replace(t.termo, '%', ''), '_', '') || '%'
          or (length(t.digitos) >= 8 and p.codigo_barras = t.digitos))
   order by l.nome, p.titulo
   limit 10;
$$;

create table if not exists public.pedidos_estoque (
  id                uuid primary key default gen_random_uuid(),
  loja_pedido       uuid not null references public.lojas(id),   -- loja do vendedor (destino)
  loja_origem       uuid not null references public.lojas(id),   -- loja que tem o produto
  produto_origem_id uuid not null references public.produtos(id),
  titulo            text not null,
  quantidade        numeric(12,3) not null check (quantidade > 0),
  observacao        text,
  solicitante       uuid not null references auth.users(id),
  status            text not null default 'pendente' check (status in ('pendente', 'transferido', 'negado', 'cancelado')),
  respondido_por    uuid references auth.users(id),
  respondido_em     timestamptz,
  quantidade_enviada numeric(12,3),
  transferencia_id  uuid references public.transferencias(id),
  created_at        timestamptz not null default now()
);
create index if not exists pedidos_estoque_pend on public.pedidos_estoque (status, loja_origem);
create index if not exists pedidos_estoque_solic on public.pedidos_estoque (solicitante, created_at desc);
alter table public.pedidos_estoque enable row level security;
drop policy if exists "pedidos_estoque: ver" on public.pedidos_estoque;
create policy "pedidos_estoque: ver" on public.pedidos_estoque for select to authenticated
  using (solicitante = auth.uid() or (public.pode_estoque() and (public.pode_ver_loja(loja_origem) or public.pode_ver_loja(loja_pedido))));
revoke insert, update, delete on public.pedidos_estoque from authenticated, anon;
grant select on public.pedidos_estoque to authenticated;

create or replace function public.pedir_estoque(_loja_pedido uuid, _produto_origem_id uuid, _quantidade numeric, _obs text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _p public.produtos; _id uuid;
begin
  if auth.uid() is null then raise exception 'Entre no sistema.'; end if;
  if not public.pode_ver_loja(_loja_pedido) then raise exception 'Sem acesso a esta loja.'; end if;
  select * into _p from public.produtos where id = _produto_origem_id;
  if not found or not _p.ativo then raise exception 'Produto não encontrado.'; end if;
  if _p.loja_id = _loja_pedido then raise exception 'Este produto já é desta loja.'; end if;
  if coalesce(_quantidade, 0) <= 0 then raise exception 'Informe a quantidade.'; end if;
  if _quantidade > _p.estoque_atual then raise exception 'A outra loja só tem % em estoque.', replace(rtrim(rtrim(_p.estoque_atual::text, '0'), '.'), '.', ','); end if;
  if exists (select 1 from public.pedidos_estoque where solicitante = auth.uid() and produto_origem_id = _p.id
               and loja_pedido = _loja_pedido and status = 'pendente') then
    raise exception 'Você já pediu este produto; aguarde a resposta.';
  end if;
  insert into public.pedidos_estoque (loja_pedido, loja_origem, produto_origem_id, titulo, quantidade, observacao, solicitante)
  values (_loja_pedido, _p.loja_id, _p.id, _p.titulo, _quantidade, nullif(trim(coalesce(_obs, '')), ''), auth.uid())
  returning id into _id;
  return _id;
end $$;

-- Transferir (com a quantidade que der) ou negar
create or replace function public.responder_pedido_estoque(_id uuid, _transferir boolean, _quantidade numeric default null)
returns text language plpgsql security definer set search_path = public as $$
declare pe public.pedidos_estoque; _q numeric; _num bigint; _tid uuid; _nome text;
begin
  select * into pe from public.pedidos_estoque where id = _id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if pe.status <> 'pendente' then raise exception 'Este pedido já foi respondido ou cancelado.'; end if;
  if not (public.pode_estoque() and public.pode_ver_loja(pe.loja_origem) and public.pode_ver_tela('pdv.transferencias')) then
    raise exception 'Só quem cuida do estoque da loja que tem o produto (com a permissão Transferências) pode responder.';
  end if;
  if not _transferir then
    update public.pedidos_estoque set status = 'negado', respondido_por = auth.uid(), respondido_em = now() where id = _id;
    return 'negado';
  end if;
  _q := coalesce(_quantidade, pe.quantidade);
  select nome into _nome from public.profiles where id = pe.solicitante;
  -- a função de sempre: confere o estoque, dá a saída e deixa "em trânsito" até a loja que pediu confirmar
  _num := public.enviar_transferencia(pe.loja_origem, pe.loja_pedido,
            jsonb_build_array(jsonb_build_object('produto_id', pe.produto_origem_id, 'quantidade', _q)),
            'Pedido do PDV de ' || coalesce(_nome, 'vendedor') || coalesce(' — ' || pe.observacao, ''));
  select id into _tid from public.transferencias where numero = _num;
  update public.pedidos_estoque
     set status = 'transferido', respondido_por = auth.uid(), respondido_em = now(), quantidade_enviada = _q, transferencia_id = _tid
   where id = _id;
  return 'Transferência nº ' || _num;
end $$;

create or replace function public.cancelar_pedido_estoque(_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.pedidos_estoque set status = 'cancelado' where id = _id and solicitante = auth.uid() and status = 'pendente';
$$;

-- Avisos para quem responde (pendentes das lojas onde cuida do estoque)
create or replace function public.pedidos_estoque_painel()
returns table (id uuid, loja_pedido_nome text, loja_origem_nome text, solicitante_nome text, titulo text, quantidade numeric,
               estoque_atual numeric, observacao text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pe.id, lp.nome, lo.nome, ps.nome, pe.titulo, pe.quantidade, p.estoque_atual, pe.observacao, pe.created_at
    from public.pedidos_estoque pe
    join public.lojas lp on lp.id = pe.loja_pedido
    join public.lojas lo on lo.id = pe.loja_origem
    join public.produtos p on p.id = pe.produto_origem_id
    left join public.profiles ps on ps.id = pe.solicitante
   where pe.status = 'pendente' and pe.created_at > now() - interval '3 days'
     and public.pode_estoque() and public.pode_ver_loja(pe.loja_origem) and public.pode_ver_tela('pdv.transferencias')
   order by pe.created_at
   limit 30;
$$;

-- Para o vendedor acompanhar os pedidos dele (último dia)
create or replace function public.meus_pedidos_estoque(_loja_pedido uuid)
returns table (id uuid, loja_origem_nome text, titulo text, quantidade numeric, status text, quantidade_enviada numeric,
               transferencia_numero bigint, transferencia_status text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pe.id, lo.nome, pe.titulo, pe.quantidade, pe.status, pe.quantidade_enviada, t.numero, t.status, pe.created_at
    from public.pedidos_estoque pe
    join public.lojas lo on lo.id = pe.loja_origem
    left join public.transferencias t on t.id = pe.transferencia_id
   where pe.solicitante = auth.uid() and pe.loja_pedido = _loja_pedido and pe.created_at > now() - interval '1 day'
   order by pe.created_at desc
   limit 10;
$$;

revoke all on function public.estoque_outras_lojas(uuid, text) from public, anon;
revoke all on function public.pedir_estoque(uuid, uuid, numeric, text) from public, anon;
revoke all on function public.responder_pedido_estoque(uuid, boolean, numeric) from public, anon;
revoke all on function public.cancelar_pedido_estoque(uuid) from public, anon;
revoke all on function public.pedidos_estoque_painel() from public, anon;
revoke all on function public.meus_pedidos_estoque(uuid) from public, anon;
grant execute on function public.estoque_outras_lojas(uuid, text) to authenticated;
grant execute on function public.pedir_estoque(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.responder_pedido_estoque(uuid, boolean, numeric) to authenticated;
grant execute on function public.cancelar_pedido_estoque(uuid) to authenticated;
grant execute on function public.pedidos_estoque_painel() to authenticated;
grant execute on function public.meus_pedidos_estoque(uuid) to authenticated;

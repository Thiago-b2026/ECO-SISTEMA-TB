-- Produto que está num LOTE da própria loja ainda não lançado: o vendedor pede para lançar (PDV e venda retroativa).
--  - pedidos_lancamento: o pedido. Aparece para quem cuida do estoque da loja e tem a tela Lotes; a pessoa abre o lote, confere,
--    aprova e lança pela função de sempre (lancar_lote_estoque). O pedido se fecha sozinho quando o item entra no estoque.
--  - Nada aqui mexe em estoque.

create table if not exists public.pedidos_lancamento (
  id             uuid primary key default gen_random_uuid(),
  loja_id        uuid not null references public.lojas(id),
  lote_id        uuid not null references public.lotes(id) on delete cascade,
  lote_item_id   uuid not null references public.lote_itens(id) on delete cascade,
  titulo         text not null,
  observacao     text,
  solicitante    uuid not null references auth.users(id),
  status         text not null default 'pendente' check (status in ('pendente', 'negado', 'cancelado')),
  respondido_por uuid references auth.users(id),
  respondido_em  timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists pedidos_lancamento_pend on public.pedidos_lancamento (status, loja_id);
create unique index if not exists pedidos_lancamento_unico on public.pedidos_lancamento (solicitante, lote_item_id) where status = 'pendente';
alter table public.pedidos_lancamento enable row level security;
drop policy if exists "pedidos_lancamento: ver" on public.pedidos_lancamento;
create policy "pedidos_lancamento: ver" on public.pedidos_lancamento for select to authenticated
  using (solicitante = auth.uid() or (public.pode_estoque() and public.pode_ver_loja(loja_id)));
revoke all on public.pedidos_lancamento from authenticated, anon;
grant select on public.pedidos_lancamento to authenticated;

create or replace function public.pedir_lancamento(_loja_id uuid, _lote_id uuid, _titulo text, _obs text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare _i public.lote_itens; _id uuid;
begin
  if auth.uid() is null then raise exception 'Entre no sistema.'; end if;
  if not public.pode_ver_loja(_loja_id) then raise exception 'Sem acesso a esta loja.'; end if;
  select i.* into _i from public.lote_itens i join public.lotes l on l.id = i.lote_id
   where l.id = _lote_id and l.loja_id = _loja_id and i.titulo = _titulo and i.lancado_produto_id is null
     and (i.ocorrencia is null or i.ocorrencia = 'avaria_parcial')
   order by i.created_at limit 1;
  if not found then raise exception 'Este produto não está mais esperando no lote. Busque de novo.'; end if;
  if exists (select 1 from public.pedidos_lancamento where solicitante = auth.uid() and lote_item_id = _i.id and status = 'pendente') then
    raise exception 'Você já pediu este produto; aguarde a resposta.';
  end if;
  insert into public.pedidos_lancamento (loja_id, lote_id, lote_item_id, titulo, observacao, solicitante)
  values (_loja_id, _lote_id, _i.id, _i.titulo, nullif(trim(coalesce(_obs, '')), ''), auth.uid())
  returning id into _id;
  return _id;
end $$;

-- pedidos do próprio vendedor; "lancado" = o item já entrou no estoque
create or replace function public.meus_pedidos_lancamento(_loja_id uuid)
returns table (id uuid, lote_nome text, titulo text, status text)
language sql stable security definer set search_path = public as $$
  select pl.id, l.nome, pl.titulo,
         case when pl.status = 'pendente' and i.lancado_produto_id is not null then 'lancado' else pl.status end
    from public.pedidos_lancamento pl
    join public.lotes l on l.id = pl.lote_id
    join public.lote_itens i on i.id = pl.lote_item_id
   where pl.solicitante = auth.uid() and pl.loja_id = _loja_id and pl.created_at > now() - interval '3 days'
   order by pl.created_at desc
   limit 10;
$$;

create or replace function public.pedidos_lancamento_painel()
returns table (id uuid, loja_nome text, lote_id uuid, lote_nome text, solicitante_nome text, titulo text, quantidade integer, pronto boolean, observacao text)
language sql stable security definer set search_path = public as $$
  select pl.id, lo.nome, l.id, l.nome, ps.nome, i.titulo, i.quantidade,
         (i.status = 'aprovado' and coalesce(i.preco_venda, 0) > 0), pl.observacao
    from public.pedidos_lancamento pl
    join public.lojas lo on lo.id = pl.loja_id
    join public.lotes l on l.id = pl.lote_id
    join public.lote_itens i on i.id = pl.lote_item_id
    left join public.profiles ps on ps.id = pl.solicitante
   where pl.status = 'pendente' and i.lancado_produto_id is null and pl.created_at > now() - interval '3 days'
     and public.pode_estoque() and public.pode_ver_loja(pl.loja_id) and public.pode_ver_tela('pdv.lotes')
   order by pl.created_at
   limit 30;
$$;

create or replace function public.negar_pedido_lancamento(_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare pl public.pedidos_lancamento;
begin
  select * into pl from public.pedidos_lancamento where id = _id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if pl.status <> 'pendente' then raise exception 'Este pedido já foi respondido ou cancelado.'; end if;
  if not (public.pode_estoque() and public.pode_ver_loja(pl.loja_id) and public.pode_ver_tela('pdv.lotes')) then
    raise exception 'Só quem cuida do estoque desta loja (com a permissão Lotes) pode responder.';
  end if;
  update public.pedidos_lancamento set status = 'negado', respondido_por = auth.uid(), respondido_em = now() where id = _id;
end $$;

create or replace function public.cancelar_pedido_lancamento(_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.pedidos_lancamento set status = 'cancelado' where id = _id and solicitante = auth.uid() and status = 'pendente';
$$;

revoke all on function public.pedir_lancamento(uuid, uuid, text, text), public.meus_pedidos_lancamento(uuid), public.pedidos_lancamento_painel(),
  public.negar_pedido_lancamento(uuid), public.cancelar_pedido_lancamento(uuid) from public, anon;
grant execute on function public.pedir_lancamento(uuid, uuid, text, text), public.meus_pedidos_lancamento(uuid), public.pedidos_lancamento_painel(),
  public.negar_pedido_lancamento(uuid), public.cancelar_pedido_lancamento(uuid) to authenticated;

-- Busca nos lotes: pelas PALAVRAS do nome, em qualquer ordem e sem acento (antes exigia a frase igual); prontos primeiro. Resto igual.
create or replace function public.produtos_em_lote_nao_lancado(_loja_id uuid, _termo text)
returns table (lote_id uuid, lote_nome text, titulo text, quantidade integer, pronto boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  _t text := trim(coalesce(_termo, ''));
  _cod text := upper(regexp_replace(_t, '[^A-Za-z0-9-]', '', 'g'));
  _n text := trim(public.normalizar_nome(_t));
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
       and ((length(_n) >= 2 and not exists (select 1 from regexp_split_to_table(_n, '\s+') w where position(w in public.normalizar_nome(i.titulo)) = 0))
            or (_cod <> '' and (upper(coalesce(i.sku, '')) = _cod
                                or regexp_replace(coalesce(i.codigo_barras, ''), '\D', '', 'g') = regexp_replace(_cod, '\D', '', 'g') and length(regexp_replace(_cod, '\D', '', 'g')) >= 8)))
     order by (i.status = 'aprovado' and coalesce(i.preco_venda, 0) > 0) desc, l.created_at desc, i.titulo
     limit 5;
end;
$$;

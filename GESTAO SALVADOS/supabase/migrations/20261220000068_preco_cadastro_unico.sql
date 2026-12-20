-- Preço no cadastro único: quando um lote (ou cadastro) traz o MESMO produto com outro preço
--  - preço MAIOR: atualiza sozinho em todos os locais (fica registrado em precos_alterados e na Auditoria);
--  - preço MENOR: o cadastro continua com o preço atual e nasce um pedido "Baixar preço" para quem tem a permissão nova
--    "Autorizar baixa de preço" (admin sempre; gerentes já ganham). Aprovou, baixa em todos os locais; negou, fica como está.

alter table public.permissoes_acoes drop constraint if exists permissoes_acoes_chave_check;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'vendas.editar', 'vendas.editar_hora', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.inativar', 'produtos.ver_custo', 'produtos.produtividade', 'dados.exportar',
  'produtos.autorizar_preco'));
insert into public.permissoes_acoes (user_id, chave, permitido)
select ur.user_id, 'produtos.autorizar_preco', true from public.user_roles ur
 where ur.role = 'gerente'
   and not exists (select 1 from public.permissoes_acoes a where a.user_id = ur.user_id and a.chave = 'produtos.autorizar_preco');

create or replace function public.pode_autorizar_preco()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.permissoes_acoes a where a.user_id = auth.uid() and a.chave = 'produtos.autorizar_preco' and a.permitido);
$$;
revoke all on function public.pode_autorizar_preco() from public, anon;
grant execute on function public.pode_autorizar_preco() to authenticated;

create table if not exists public.pedidos_preco (
  id             uuid primary key default gen_random_uuid(),
  catalogo_id    uuid not null references public.catalogo(id) on delete cascade,
  loja_id        uuid not null references public.lojas(id),
  titulo         text not null,
  sku            text,
  preco_atual    numeric not null,
  preco_novo     numeric not null check (preco_novo > 0),
  origem         text,
  solicitante    uuid default auth.uid() references auth.users(id) on delete set null,
  status         text not null default 'pendente' check (status in ('pendente', 'aprovado', 'negado')),
  respondido_por uuid references auth.users(id) on delete set null,
  respondido_em  timestamptz,
  created_at     timestamptz not null default now()
);
create unique index if not exists pedidos_preco_um_pendente on public.pedidos_preco (catalogo_id) where status = 'pendente';
alter table public.pedidos_preco enable row level security;
drop policy if exists "pedidos_preco: ver" on public.pedidos_preco;
create policy "pedidos_preco: ver" on public.pedidos_preco for select to authenticated
  using (solicitante = auth.uid() or (public.pode_autorizar_preco() and public.pode_ver_loja(loja_id)));
revoke all on public.pedidos_preco from authenticated, anon;
grant select on public.pedidos_preco to authenticated;

-- preço que subiu sozinho (para o aviso do lançamento e consulta)
create table if not exists public.precos_alterados (
  id uuid primary key default gen_random_uuid(),
  catalogo_id uuid not null references public.catalogo(id) on delete cascade,
  preco_antes numeric, preco_depois numeric, origem text,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.precos_alterados enable row level security;
drop policy if exists "precos_alterados: ver" on public.precos_alterados;
create policy "precos_alterados: ver" on public.precos_alterados for select to authenticated using (true);
revoke all on public.precos_alterados from authenticated, anon;
grant select on public.precos_alterados to authenticated;

-- interna (chamada pelo cadastro e pelo lote): 'igual' | 'subiu' | 'pedido'
create or replace function public.registrar_preco_novo(_catalogo uuid, _loja uuid, _preco numeric, _origem text)
returns text language plpgsql security definer set search_path = public as $$
declare _atual public.produtos;
begin
  select * into _atual from public.produtos where catalogo_id = _catalogo order by ativo desc, updated_at desc nulls last limit 1;
  if _atual.id is null or _preco is null or _preco <= 0 or _preco = _atual.preco_venda then return 'igual'; end if;
  if _preco > _atual.preco_venda then
    perform set_config('app.preco_auto', '1', true);
    update public.produtos set preco_venda = _preco where catalogo_id = _catalogo and preco_venda is distinct from _preco;
    perform set_config('app.preco_auto', '', true);
    insert into public.precos_alterados (catalogo_id, preco_antes, preco_depois, origem) values (_catalogo, _atual.preco_venda, _preco, _origem);
    return 'subiu';
  end if;
  insert into public.pedidos_preco (catalogo_id, loja_id, titulo, sku, preco_atual, preco_novo, origem)
  values (_catalogo, _loja, _atual.titulo, _atual.sku, _atual.preco_venda, _preco, _origem)
  on conflict (catalogo_id) where status = 'pendente'
  do update set preco_novo = excluded.preco_novo, preco_atual = excluded.preco_atual, origem = excluded.origem, loja_id = excluded.loja_id,
                solicitante = auth.uid(), created_at = now();
  return 'pedido';
end $$;
revoke all on function public.registrar_preco_novo(uuid, uuid, numeric, text) from public, anon, authenticated;

create or replace function public.pedidos_preco_painel()
returns table (id uuid, loja_nome text, titulo text, sku text, preco_atual numeric, preco_novo numeric, origem text, solicitante_nome text, estoque numeric, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pp.id, l.nome, pp.titulo, pp.sku, pp.preco_atual, pp.preco_novo, pp.origem, ps.nome,
         (select sum(greatest(p.estoque_atual, 0)) from public.produtos p where p.catalogo_id = pp.catalogo_id and p.ativo), pp.created_at
    from public.pedidos_preco pp
    join public.lojas l on l.id = pp.loja_id
    left join public.profiles ps on ps.id = pp.solicitante
   where pp.status = 'pendente' and public.pode_autorizar_preco() and public.pode_ver_loja(pp.loja_id)
   order by pp.created_at
   limit 50;
$$;

create or replace function public.responder_pedido_preco(_id uuid, _aprovar boolean)
returns void language plpgsql security definer set search_path = public as $$
declare pp public.pedidos_preco;
begin
  select * into pp from public.pedidos_preco where id = _id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if pp.status <> 'pendente' then raise exception 'Este pedido já foi respondido.'; end if;
  if not (public.pode_autorizar_preco() and public.pode_ver_loja(pp.loja_id)) then
    raise exception 'Sem permissão para autorizar baixa de preço.';
  end if;
  if _aprovar then
    perform set_config('app.preco_auto', '1', true);
    update public.produtos set preco_venda = pp.preco_novo where catalogo_id = pp.catalogo_id and preco_venda is distinct from pp.preco_novo;
    perform set_config('app.preco_auto', '', true);
  end if;
  update public.pedidos_preco set status = case when _aprovar then 'aprovado' else 'negado' end, respondido_por = auth.uid(), respondido_em = now()
   where id = _id;
end $$;
revoke all on function public.pedidos_preco_painel(), public.responder_pedido_preco(uuid, boolean) from public, anon;
grant execute on function public.pedidos_preco_painel(), public.responder_pedido_preco(uuid, boolean) to authenticated;

-- preço automático não pede a permissão "Alterar preço" (copiado do banco em 20/12; só a condição do preço mudou)
CREATE OR REPLACE FUNCTION public.checa_acoes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare _n jsonb := to_jsonb(new); _o jsonb;
begin
  if tg_op = 'UPDATE' then _o := to_jsonb(old); end if;
  if tg_table_name = 'vendas' then
    if tg_op = 'INSERT' and coalesce((_n ->> 'desconto')::numeric, 0) > 0 and not public.permite_acao('vendas.desconto') then
      raise exception 'Sem permissão para dar desconto. Peça a um gerente.';
    end if;
    if tg_op = 'UPDATE' and _n ->> 'status' = 'cancelada' and _o ->> 'status' <> 'cancelada' and not public.permite_acao('vendas.cancelar') then
      raise exception 'Sem permissão para cancelar venda. Peça a um gerente.';
    end if;
  elsif tg_table_name = 'caixa_movimentos' then
    if _n ->> 'tipo' = 'sangria' and not public.permite_acao('caixa.sangria') then
      raise exception 'Sem permissão para fazer sangria.';
    end if;
    if _n ->> 'tipo' = 'suprimento' and not public.permite_acao('caixa.suprimento') then
      raise exception 'Sem permissão para fazer suprimento.';
    end if;
  elsif tg_table_name = 'produtos' then
    if tg_op = 'UPDATE' and (_n -> 'preco_venda') is distinct from (_o -> 'preco_venda') and not public.permite_acao('produtos.alterar_preco')
       and coalesce(current_setting('app.preco_auto', true), '') <> '1' then
      raise exception 'Sem permissão para alterar preço de venda.';
    end if;
  elsif tg_table_name = 'stock_movements' then
    if _n ->> 'venda_id' is null and _n ->> 'tipo' in ('ajuste', 'perda', 'devolucao') and not public.permite_acao('produtos.ajustar_estoque') then
      raise exception 'Sem permissão para ajustar estoque.';
    end if;
  end if;
  return new;
end;
$function$;

-- ficha nova ligada a cadastro existente: aplica a regra do preço (versão da 0067 + regra)
create or replace function public.produtos_catalogo_ins()
returns trigger language plpgsql security definer set search_path = public as $$
declare _ean text; _irma public.produtos; c uuid := new.catalogo_id; _preco_veio numeric := new.preco_venda; _origem text;
begin
  _ean := nullif(regexp_replace(coalesce(new.codigo_barras, ''), '\D', '', 'g'), '');
  if c is null then
    select x.catalogo_id into c from public.produtos x
     where x.sku = new.sku and x.loja_id <> new.loja_id
       and not exists (select 1 from public.produtos y where y.catalogo_id = x.catalogo_id and y.loja_id = new.loja_id)
     limit 1;
  end if;
  if c is null and _ean is not null and length(_ean) >= 8 then
    select x.catalogo_id into c from public.produtos x
     where x.ativo and x.loja_id <> new.loja_id
       and regexp_replace(coalesce(x.codigo_barras, ''), '\D', '', 'g') = _ean
       and not exists (select 1 from public.produtos y where y.catalogo_id = x.catalogo_id and y.loja_id = new.loja_id)
     order by x.created_at limit 1;
  end if;
  if c is null and length(public.normalizar_nome(new.titulo)) >= 3 then
    select x.catalogo_id into c from public.produtos x
     where x.ativo and x.loja_id <> new.loja_id
       and public.normalizar_nome(x.titulo) = public.normalizar_nome(new.titulo)
       and not exists (select 1 from public.produtos y where y.catalogo_id = x.catalogo_id and y.loja_id = new.loja_id)
     order by x.created_at limit 1;
  end if;
  if c is null then
    insert into public.catalogo default values returning id into c;
  else
    if exists (select 1 from public.produtos y where y.catalogo_id = c and y.loja_id = new.loja_id) then
      raise exception 'Este produto já tem ficha nesta loja (cadastro único). Dê entrada na ficha existente.';
    end if;
    select * into _irma from public.produtos where catalogo_id = c order by ativo desc, updated_at desc nulls last limit 1;
    if found then
      new.titulo := _irma.titulo; new.codigo_barras := coalesce(_irma.codigo_barras, new.codigo_barras);
      new.categoria := coalesce(_irma.categoria, new.categoria); new.marca := coalesce(_irma.marca, new.marca);
      new.preco_venda := _irma.preco_venda; new.preco_de := coalesce(_irma.preco_de, new.preco_de);
      new.foto_url := coalesce(_irma.foto_url, new.foto_url); new.ml_link := coalesce(_irma.ml_link, new.ml_link);
      new.ncm := coalesce(_irma.ncm, new.ncm); new.cest := coalesce(_irma.cest, new.cest); new.cfop := coalesce(_irma.cfop, new.cfop);
      new.origem := coalesce(_irma.origem, new.origem); new.unidade := coalesce(_irma.unidade, new.unidade);
      new.mercadologico_id := coalesce(_irma.mercadologico_id, new.mercadologico_id);
      -- preço diferente do cadastro: maior atualiza em todos os locais; menor vira pedido de autorização
      _origem := case when new.lote_id is not null then 'Lote ' || coalesce((select nome from public.lotes where id = new.lote_id), '')
                      else 'Cadastro ' || coalesce(new.cadastro_origem, 'avulso') end;
      if public.registrar_preco_novo(c, new.loja_id, _preco_veio, _origem) = 'subiu' then new.preco_venda := _preco_veio; end if;
      -- cadastro avulso/planilha/transferência usa o mesmo SKU (item de lote mantém o da etiqueta)
      if new.lote_item_id is null and not exists (select 1 from public.produtos where loja_id = new.loja_id and sku = _irma.sku) then
        new.sku := _irma.sku;
      end if;
    end if;
  end if;
  new.catalogo_id := c;
  return new;
end $$;

-- lote: ao somar num produto que já existe, aplica a regra do preço; devolve quantos pedidos e aumentos houve (versão da 0067)
CREATE OR REPLACE FUNCTION public.lancar_lote_estoque(_lote_id uuid, _vinculos jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _l public.lotes;
  _i public.lote_itens;
  _p public.produtos;
  _pid uuid;
  _ean text;
  _novos int := 0;
  _somados int := 0;
  _estoque numeric;
  _inicio timestamptz := clock_timestamp();
  _restam int := 0;
  _cat uuid;
  _alvo public.produtos;
begin
  if not (public.pode_estoque() and public.pode_ver_lote(_lote_id)) then raise exception 'Sem permissão'; end if;
  select * into _l from public.lotes where id = _lote_id for update;
  for _i in
    select * from public.lote_itens
    where lote_id = _lote_id
      and status = 'aprovado'
      and (ocorrencia is null or ocorrencia = 'avaria_parcial')
      and preco_venda is not null and preco_venda > 0
      and lancado_produto_id is null
      and not exists (select 1 from public.produtos p where p.lote_item_id = lote_itens.id)
    for update
  loop
    -- para antes do limite de 8 s do site; quem chama repete até restam = 0
    exit when clock_timestamp() - _inicio > interval '4 seconds';
    _ean := nullif(regexp_replace(coalesce(_i.codigo_barras, ''), '\D', '', 'g'), '');
    _p := null;
    _cat := null;
    -- escolhido na conferência: somar neste produto (nome parecido, mesmo modelo ou mesmo anúncio).
    -- Se o escolhido é de OUTRA loja, usa o mesmo cadastro único: soma na ficha desta loja ou cria a ficha ligada a ele.
    if coalesce(_vinculos, '{}'::jsonb) ? _i.id::text then
      select * into _alvo from public.produtos
       where id = (_vinculos ->> _i.id::text)::uuid and ativo and public.pode_ver_loja(loja_id);
      if _alvo.id is null then
        raise exception 'O produto escolhido para somar "%" não existe mais ou foi inativado. Abra a conferência de novo.', _i.titulo;
      end if;
      if _alvo.loja_id = _l.loja_id then
        select * into _p from public.produtos where id = _alvo.id for update;
      else
        select * into _p from public.produtos where catalogo_id = _alvo.catalogo_id and loja_id = _l.loja_id and ativo for update;
        if _p.id is null then
          if exists (select 1 from public.produtos where catalogo_id = _alvo.catalogo_id and loja_id = _l.loja_id) then
            raise exception 'O cadastro escolhido para "%" está inativo nesta loja. Reative-o ou escolha Criar novo.', _i.titulo;
          end if;
          _cat := _alvo.catalogo_id;
        end if;
      end if;
    end if;
    -- mesmo produto na loja: código de barras primeiro, depois nome
    if _p.id is null and _cat is null and _ean is not null and length(_ean) >= 8 then
      select * into _p from public.produtos
       where loja_id = _l.loja_id and ativo
         and regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g') = _ean
       order by created_at limit 1 for update;
    end if;
    if _p.id is null and _cat is null and length(public.normalizar_nome(_i.titulo)) >= 3 then
      select * into _p from public.produtos
       where loja_id = _l.loja_id and ativo
         and public.normalizar_nome(titulo) = public.normalizar_nome(_i.titulo)
       order by created_at limit 1 for update;
    end if;

    if _p.id is not null then
      -- soma no existente: custo médio ponderado (quando os dois custos existem)
      _estoque := greatest(coalesce(_p.estoque_atual, 0), 0);
      if _i.custo_unit is not null then
        update public.produtos
           set custo_unit = case when custo_unit is null or _estoque + _i.quantidade <= 0 then _i.custo_unit
                                 else round((_estoque * custo_unit + _i.quantidade * _i.custo_unit) / (_estoque + _i.quantidade), 2) end,
               codigo_barras = coalesce(codigo_barras, _ean)
         where id = _p.id;
      end if;
      -- produto que não tinha "De": passa a ter o preço achado no ML
      if _p.preco_de is null and _i.preco_ml is not null then
        update public.produtos set preco_de = _i.preco_ml where id = _p.id;
      end if;
      _pid := _p.id;
      _somados := _somados + 1;
      -- preço do lote diferente: maior atualiza em todos os locais; menor vira pedido de autorização
      perform public.registrar_preco_novo(_p.catalogo_id, _l.loja_id, _i.preco_venda, 'Lote ' || _l.nome);
    else
      insert into public.produtos (loja_id, sku, codigo_barras, titulo, categoria, marca, grade, preco_venda, preco_de,
                                   custo_unit, foto_url, ml_link, lote_id, lote_item_id, catalogo_id)
      values (_l.loja_id, _i.sku, _i.codigo_barras, _i.titulo, _i.categoria, _i.marca, _i.grade, _i.preco_venda,
              _i.preco_ml, _i.custo_unit, _i.foto_url, _i.ml_link, _l.id, _i.id, _cat)
      returning id into _pid;
      _novos := _novos + 1;
    end if;

    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_l.loja_id, _pid, 'entrada', _i.quantidade, _i.custo_unit,
            'Entrada do lote ' || _l.nome || case when _cat is not null then ' (cadastro único escolhido na conferência)' when _p.id is not null then case when coalesce(_vinculos, '{}'::jsonb) ? _i.id::text then ' (somado ao produto escolhido na conferência)' else ' (somado ao produto já cadastrado)' end else '' end);
    update public.lote_itens set lancado_produto_id = _pid where id = _i.id;
  end loop;
  if _novos + _somados > 0 and _l.status = 'em_criacao' then
    update public.lotes set status = 'disponivel' where id = _lote_id;
  end if;
  select count(*) into _restam from public.lote_itens i
   where i.lote_id = _lote_id
     and i.status = 'aprovado'
     and (i.ocorrencia is null or i.ocorrencia = 'avaria_parcial')
     and i.preco_venda is not null and i.preco_venda > 0
     and i.lancado_produto_id is null
     and not exists (select 1 from public.produtos p where p.lote_item_id = i.id);
  return jsonb_build_object('novos', _novos, 'somados', _somados, 'restam', _restam,
    'pedidos_preco', (select count(*) from public.pedidos_preco where solicitante = auth.uid() and created_at = now()),
    'precos_subiram', (select count(*) from public.precos_alterados where user_id = auth.uid() and created_at = now()));
end;
$function$;

-- Cadastro único (fase 1): o mesmo produto tem UM cadastro (catálogo) e uma FICHA por local (Depósito, Monte Sinai, Eldorado).
-- A ficha (public.produtos) continua guardando estoque, custo, SKU e histórico da loja: PDV, vendas e relatórios seguem iguais.
-- Nome, código de barras, foto, link, categoria, fiscal e PREÇO são do cadastro: mudou numa ficha, muda nas outras.
-- O banco não deixa ter duas fichas do mesmo cadastro na mesma loja.
-- Também cria o local "Depósito Salvados" (não vende).

-- 1) cadastro único
create table if not exists public.catalogo (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null
);
comment on table public.catalogo is 'Cadastro único do produto (PDV Salvados). As fichas por loja ficam em produtos.catalogo_id.';
alter table public.catalogo enable row level security;
drop policy if exists "catalogo: ler" on public.catalogo;
create policy "catalogo: ler" on public.catalogo for select to authenticated using (true);
grant select on public.catalogo to authenticated;

alter table public.produtos add column if not exists catalogo_id uuid references public.catalogo(id);
comment on column public.produtos.catalogo_id is 'Cadastro único deste produto; a mesma loja não pode ter duas fichas do mesmo cadastro.';

-- 2) liga os cadastros que já existem: mesmo SKU em outra loja (já transferido), mesmo código de barras ou mesmo nome
--    com o MESMO preço. Preço diferente fica separado para conferir em "Possíveis repetidos" (entre lojas).
do $$
declare r record; c uuid;
begin
  set local session_replication_role = replica; -- só grava o vínculo: sem auditoria, sem updated_at, sem travas
  for r in
    select id, loja_id, sku, preco_venda, ativo, nullif(regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g'), '') ean,
           public.normalizar_nome(titulo) nome
      from public.produtos where catalogo_id is null order by created_at, id
  loop
    c := null;
    select x.catalogo_id into c from public.produtos x
     where x.sku = r.sku and x.loja_id <> r.loja_id and x.catalogo_id is not null
       and not exists (select 1 from public.produtos y where y.catalogo_id = x.catalogo_id and y.loja_id = r.loja_id)
     limit 1;
    if c is null and r.ativo and r.ean is not null and length(r.ean) >= 8 then
      select x.catalogo_id into c from public.produtos x
       where x.ativo and x.loja_id <> r.loja_id and x.catalogo_id is not null and x.preco_venda = r.preco_venda
         and regexp_replace(coalesce(x.codigo_barras, ''), '\D', '', 'g') = r.ean
         and not exists (select 1 from public.produtos y where y.catalogo_id = x.catalogo_id and y.loja_id = r.loja_id)
       limit 1;
    end if;
    if c is null and r.ativo and length(r.nome) >= 3 then
      select x.catalogo_id into c from public.produtos x
       where x.ativo and x.loja_id <> r.loja_id and x.catalogo_id is not null and x.preco_venda = r.preco_venda
         and public.normalizar_nome(x.titulo) = r.nome
         and not exists (select 1 from public.produtos y where y.catalogo_id = x.catalogo_id and y.loja_id = r.loja_id)
       limit 1;
    end if;
    if c is null then insert into public.catalogo (created_by) values (null) returning id into c; end if;
    update public.produtos set catalogo_id = c where id = r.id;
  end loop;
  set local session_replication_role = origin; -- religa gatilhos para o resto da migration
end $$;

alter table public.produtos alter column catalogo_id set not null;
create unique index if not exists produtos_catalogo_loja_key on public.produtos (catalogo_id, loja_id);
create index if not exists produtos_sku_idx on public.produtos (sku);

-- 3) ficha nova: acha o cadastro único (mesmo SKU de outra loja, mesmo código de barras ou mesmo nome) ou cria um.
--    Ligada a um cadastro que já existe, copia dele nome, foto, preço etc. (preço único).
create or replace function public.produtos_catalogo_ins()
returns trigger language plpgsql security definer set search_path = public as $$
declare _ean text; _irma public.produtos; c uuid := new.catalogo_id;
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
      -- cadastro avulso/planilha/transferência usa o mesmo SKU (item de lote mantém o da etiqueta)
      if new.lote_item_id is null and not exists (select 1 from public.produtos where loja_id = new.loja_id and sku = _irma.sku) then
        new.sku := _irma.sku;
      end if;
    end if;
  end if;
  new.catalogo_id := c;
  return new;
end $$;
drop trigger if exists trg_produtos_catalogo_ins on public.produtos;
create trigger trg_produtos_catalogo_ins before insert on public.produtos for each row execute function public.produtos_catalogo_ins();

-- 4) mudou o cadastro numa ficha: muda nas fichas das outras lojas (nome, código, foto, link, categoria, fiscal e preço)
create or replace function public.produtos_catalogo_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  update public.produtos x
     set titulo = new.titulo, codigo_barras = new.codigo_barras, categoria = new.categoria, marca = new.marca,
         preco_venda = new.preco_venda, preco_de = new.preco_de, foto_url = new.foto_url, ml_link = new.ml_link,
         ncm = new.ncm, cest = new.cest, cfop = new.cfop, origem = new.origem, unidade = new.unidade,
         mercadologico_id = new.mercadologico_id
   where x.catalogo_id = new.catalogo_id and x.id <> new.id
     and (x.titulo, x.codigo_barras, x.categoria, x.marca, x.preco_venda, x.preco_de, x.foto_url, x.ml_link,
          x.ncm, x.cest, x.cfop, x.origem, x.unidade, x.mercadologico_id)
         is distinct from
         (new.titulo, new.codigo_barras, new.categoria, new.marca, new.preco_venda, new.preco_de, new.foto_url, new.ml_link,
          new.ncm, new.cest, new.cfop, new.origem, new.unidade, new.mercadologico_id);
  return null;
end $$;
drop trigger if exists trg_produtos_catalogo_sync on public.produtos;
create trigger trg_produtos_catalogo_sync after update of titulo, codigo_barras, categoria, marca, preco_venda, preco_de, foto_url,
  ml_link, ncm, cest, cfop, origem, unidade, mercadologico_id on public.produtos
  for each row execute function public.produtos_catalogo_sync();

-- 5) ligar ao mesmo cadastro (Possíveis repetidos entre lojas): a ficha _produto passa a usar o cadastro de _ao
--    (nome, preço, foto… de _ao). Estoque, SKU e histórico de cada loja não mudam.
create or replace function public.vincular_catalogo(_produto uuid, _ao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _p public.produtos; _a public.produtos; _velho uuid;
begin
  if not public.pode_inativar_produto() then
    raise exception 'Sem permissão para ligar cadastros (precisa de "Inativar e reativar produto").';
  end if;
  select * into _p from public.produtos where id = _produto;
  select * into _a from public.produtos where id = _ao;
  if _p.id is null or _a.id is null or not (public.pode_ver_loja(_p.loja_id) and public.pode_ver_loja(_a.loja_id)) then
    raise exception 'Produto não encontrado.';
  end if;
  if _p.catalogo_id = _a.catalogo_id then return; end if;
  _velho := _p.catalogo_id;
  if exists (select 1 from public.produtos x join public.produtos y on y.loja_id = x.loja_id
              where x.catalogo_id = _velho and y.catalogo_id = _a.catalogo_id) then
    raise exception 'Os dois cadastros já têm ficha na mesma loja. Use Juntar dentro da loja primeiro.';
  end if;
  update public.produtos
     set catalogo_id = _a.catalogo_id, titulo = _a.titulo, codigo_barras = coalesce(_a.codigo_barras, codigo_barras),
         categoria = coalesce(_a.categoria, categoria), marca = coalesce(_a.marca, marca), preco_venda = _a.preco_venda,
         preco_de = coalesce(_a.preco_de, preco_de), foto_url = coalesce(_a.foto_url, foto_url), ml_link = coalesce(_a.ml_link, ml_link),
         ncm = coalesce(_a.ncm, ncm), cest = coalesce(_a.cest, cest), cfop = coalesce(_a.cfop, cfop), origem = coalesce(_a.origem, origem),
         unidade = coalesce(_a.unidade, unidade), mercadologico_id = coalesce(_a.mercadologico_id, mercadologico_id)
   where catalogo_id = _velho;
  delete from public.produtos_nao_repetidos where (a = least(_produto, _ao) and b = greatest(_produto, _ao));
  delete from public.catalogo c where c.id = _velho and not exists (select 1 from public.produtos where catalogo_id = _velho);
end $$;
revoke all on function public.vincular_catalogo(uuid, uuid) from public, anon;
grant execute on function public.vincular_catalogo(uuid, uuid) to authenticated;

-- 6) Depósito Salvados: recebe lotes e cadastros novos; não vende (sem PDV), envia para as lojas por transferência
alter table public.lojas add column if not exists deposito boolean not null default false;
comment on column public.lojas.deposito is 'Local de estoque (PDV Salvados): recebe lotes e cadastros, não vende; envia para as lojas por transferência.';
insert into public.lojas (nome, codigo, deposito, sistemas, ativo, rede_id)
select 'Depósito Salvados', 'DEP', true, '{pdv}', true, (select rede_id from public.lojas where nome = 'Monte Sinai')
where not exists (select 1 from public.lojas where codigo = 'DEP');
-- gerentes e estoquista enxergam o Depósito (o admin já vê tudo; dá para tirar em Cadastro de usuários)
insert into public.usuario_lojas (user_id, loja_id)
select distinct ur.user_id, l.id from public.user_roles ur cross join public.lojas l
 where l.codigo = 'DEP' and ur.role::text in ('gerente', 'estoquista')
on conflict do nothing;

create or replace function public.trava_venda_deposito()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.lojas where id = new.loja_id and deposito) then
    raise exception 'O Depósito não vende. Transfira o produto para uma loja e venda por lá.';
  end if;
  return new;
end $$;
drop trigger if exists trg_trava_venda_deposito on public.vendas;
create trigger trg_trava_venda_deposito before insert on public.vendas for each row execute function public.trava_venda_deposito();

-- 7) lote e transferência usam o cadastro único (copiado do banco em 20/12 e ajustado)
drop function if exists public.lancar_lote_estoque(uuid, jsonb);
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
  return jsonb_build_object('novos', _novos, 'somados', _somados, 'restam', _restam);
end;
$function$;
revoke all on function public.lancar_lote_estoque(uuid, jsonb) from public, anon;
grant execute on function public.lancar_lote_estoque(uuid, jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.receber_transferencia(_transf_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare _t public.transferencias; _ti public.transferencia_itens; _p public.produtos; _dest uuid; _n int := 0;
begin
  select * into _t from public.transferencias where id = _transf_id for update;
  if not found or not (public.pode_estoque() and public.pode_ver_loja(_t.loja_destino)) then raise exception 'Sem permissão na loja de destino'; end if;
  if _t.status <> 'em_transito' then raise exception 'Transferência já %', _t.status; end if;
  for _ti in select * from public.transferencia_itens where transferencia_id = _transf_id loop
    select * into _p from public.produtos where id = _ti.produto_id;
    _dest := null;
    select id into _dest from public.produtos where loja_id = _t.loja_destino and catalogo_id = _p.catalogo_id
     order by ativo desc, created_at limit 1;
    if _dest is null then
      select id into _dest from public.produtos where loja_id = _t.loja_destino and sku = _p.sku;
    end if;
    if _dest is null then
      insert into public.produtos (loja_id, sku, codigo_barras, titulo, categoria, marca, grade, preco_venda, preco_de,
                                   custo_unit, foto_url, ml_link, lote_id, catalogo_id)
      values (_t.loja_destino, _p.sku, _p.codigo_barras, _p.titulo, _p.categoria, _p.marca, _p.grade, _p.preco_venda, _p.preco_de,
              _p.custo_unit, _p.foto_url, _p.ml_link, _p.lote_id, _p.catalogo_id)
      returning id into _dest;
    end if;
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_t.loja_destino, _dest, 'transferencia_entrada', _ti.quantidade, _p.custo_unit, 'Transferência nº ' || _t.numero);
    update public.transferencia_itens set produto_destino = _dest where id = _ti.id;
    _n := _n + 1;
  end loop;
  update public.transferencias set status = 'recebida', recebido_por = auth.uid(), recebido_em = now() where id = _transf_id;
  return _n;
end;
$function$;

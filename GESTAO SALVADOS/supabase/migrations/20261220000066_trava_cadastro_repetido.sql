-- Trava de cadastro repetido (20/12/2026). Na Monte Sinai havia 18 pares do mesmo produto escrito diferente.
--  1) Lançar lote: a conferência na tela mostra os itens parecidos com cadastros da loja e a pessoa escolhe
--     "somar neste" ou "criar novo"; a escolha vem em _vinculos {item_id: produto_id}.
--  2) Produto avulso e planilha: "É outro produto" pede o motivo, que fica gravado no cadastro (aparece na Auditoria).
--  3) Possíveis repetidos: juntar_produtos passa o estoque de um cadastro para o outro (com histórico) e inativa o que sai;
--     "Não são o mesmo" fica em produtos_nao_repetidos para não aparecer de novo.

alter table public.produtos add column if not exists motivo_parecido text;
comment on column public.produtos.motivo_parecido is 'Cadastrado mesmo com nome parecido a outro: motivo informado (outra cor, tamanho, voltagem, modelo...)';

-- 1) lançar lote com a escolha da conferência (cópia da função do banco em 20/12/2026 + _vinculos)
drop function if exists public.lancar_lote_estoque(uuid);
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
    -- escolhido na conferência: somar neste produto (nome parecido, mesmo modelo ou mesmo anúncio)
    if coalesce(_vinculos, '{}'::jsonb) ? _i.id::text then
      select * into _p from public.produtos
       where id = (_vinculos ->> _i.id::text)::uuid and loja_id = _l.loja_id and ativo for update;
      if _p.id is null then
        raise exception 'O produto escolhido para somar "%" não existe mais ou foi inativado. Abra a conferência de novo.', _i.titulo;
      end if;
    end if;
    -- mesmo produto na loja: código de barras primeiro, depois nome
    if _p.id is null and _ean is not null and length(_ean) >= 8 then
      select * into _p from public.produtos
       where loja_id = _l.loja_id and ativo
         and regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g') = _ean
       order by created_at limit 1 for update;
    end if;
    if _p.id is null and length(public.normalizar_nome(_i.titulo)) >= 3 then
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
                                   custo_unit, foto_url, ml_link, lote_id, lote_item_id)
      values (_l.loja_id, _i.sku, _i.codigo_barras, _i.titulo, _i.categoria, _i.marca, _i.grade, _i.preco_venda,
              _i.preco_ml, _i.custo_unit, _i.foto_url, _i.ml_link, _l.id, _i.id)
      returning id into _pid;
      _novos := _novos + 1;
    end if;

    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_l.loja_id, _pid, 'entrada', _i.quantidade, _i.custo_unit,
            'Entrada do lote ' || _l.nome || case when _p.id is not null then case when coalesce(_vinculos, '{}'::jsonb) ? _i.id::text then ' (somado ao produto escolhido na conferência)' else ' (somado ao produto já cadastrado)' end else '' end);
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

-- 2) criar produto com o motivo de "É outro produto" (cópia da função do banco em 20/12/2026 + _motivo_parecido)
drop function if exists public.criar_produto(uuid, text, numeric, numeric, text, text, numeric, text, text, text, text, text, numeric);
CREATE OR REPLACE FUNCTION public.criar_produto(_loja_id uuid, _titulo text, _preco numeric, _quantidade numeric, _codigo_barras text DEFAULT NULL::text, _categoria text DEFAULT NULL::text, _custo numeric DEFAULT NULL::numeric, _grade text DEFAULT 'A'::text, _forma text DEFAULT 'avulso'::text, _marca text DEFAULT NULL::text, _foto_url text DEFAULT NULL::text, _ml_link text DEFAULT NULL::text, _preco_de numeric DEFAULT NULL::numeric, _motivo_parecido text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _pid uuid;
  _ean text := nullif(regexp_replace(coalesce(_codigo_barras, ''), '\D', '', 'g'), '');
  _dup public.produtos;
  _f text := case when _forma = 'planilha' then 'planilha' else 'avulso' end;
begin
  if not (public.pode_cadastrar_produto() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'; end if;
  if coalesce(trim(_titulo), '') = '' or _preco is null or _preco < 0 then raise exception 'Título e preço são obrigatórios'; end if;
  if _ean is not null and length(_ean) >= 8 then
    select * into _dup from public.produtos
     where loja_id = _loja_id and ativo and regexp_replace(coalesce(codigo_barras, ''), '\D', '', 'g') = _ean limit 1;
    if found then raise exception 'Produto já cadastrado nesta loja (% · %), mesmo código de barras. Dê entrada no existente.', _dup.sku, _dup.titulo; end if;
  end if;
  select * into _dup from public.produtos
   where loja_id = _loja_id and ativo and public.normalizar_nome(titulo) = public.normalizar_nome(_titulo) limit 1;
  if found then raise exception 'Produto já cadastrado nesta loja (% · %), mesmo nome. Dê entrada no existente ou mude o nome.', _dup.sku, _dup.titulo; end if;

  insert into public.produtos (loja_id, sku, titulo, preco_venda, codigo_barras, categoria, custo_unit, grade, cadastro_origem,
                               marca, foto_url, ml_link, preco_de, motivo_parecido)
  values (_loja_id, 'A' || nextval('public.produtos_sku_seq'), trim(_titulo), _preco, _ean, _categoria, _custo,
          coalesce(nullif(upper(trim(_grade)), ''), 'A'), _f,
          nullif(trim(_marca), ''), nullif(trim(_foto_url), ''), nullif(trim(_ml_link), ''), _preco_de, nullif(trim(_motivo_parecido), ''))
  returning id into _pid;
  if coalesce(_quantidade, 0) > 0 then
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_loja_id, _pid, 'entrada', _quantidade, _custo, case when _f = 'planilha' then 'Cadastro por planilha' else 'Cadastro avulso' end);
  end if;
  return _pid;
end;
$function$;
revoke all on function public.criar_produto(uuid, text, numeric, numeric, text, text, numeric, text, text, text, text, text, numeric, text) from public, anon;
grant execute on function public.criar_produto(uuid, text, numeric, numeric, text, text, numeric, text, text, text, text, text, numeric, text) to authenticated;

-- 3) pares que a pessoa disse que NÃO são o mesmo produto (a < b)
create table if not exists public.produtos_nao_repetidos (
  a uuid not null references public.produtos(id) on delete cascade,
  b uuid not null references public.produtos(id) on delete cascade,
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
alter table public.produtos_nao_repetidos enable row level security;
drop policy if exists "nao_repetidos: ler" on public.produtos_nao_repetidos;
create policy "nao_repetidos: ler" on public.produtos_nao_repetidos for select to authenticated
  using (exists (select 1 from public.produtos p where p.id = a and public.pode_ver_loja(p.loja_id)));
drop policy if exists "nao_repetidos: marcar" on public.produtos_nao_repetidos;
create policy "nao_repetidos: marcar" on public.produtos_nao_repetidos for insert to authenticated
  with check (public.pode_estoque() and exists (select 1 from public.produtos p where p.id = a and public.pode_ver_loja(p.loja_id)));
grant select, insert on public.produtos_nao_repetidos to authenticated;

create or replace function public.juntar_produtos(_fica uuid, _sai uuid)
returns numeric language plpgsql security definer set search_path = public as $$
declare _f public.produtos; _s public.produtos; _q numeric; _est numeric;
begin
  if not (public.pode_inativar_produto() and public.permite_acao('produtos.ajustar_estoque')) then
    raise exception 'Sem permissão para juntar cadastros (precisa de "Inativar e reativar produto" e "Ajustar estoque").';
  end if;
  if _fica = _sai then raise exception 'Escolha dois cadastros diferentes.'; end if;
  -- trava os dois sempre na mesma ordem
  perform 1 from public.produtos where id in (_fica, _sai) order by id for update;
  select * into _f from public.produtos where id = _fica;
  select * into _s from public.produtos where id = _sai;
  if _f.id is null or _s.id is null or not public.pode_ver_loja(_f.loja_id) then raise exception 'Produto não encontrado.'; end if;
  if _f.loja_id <> _s.loja_id then raise exception 'Só dá para juntar cadastros da mesma loja.'; end if;
  if not (_f.ativo and _s.ativo) then raise exception 'Os dois cadastros precisam estar ativos.'; end if;
  if exists (select 1 from public.transferencia_itens ti join public.transferencias t on t.id = ti.transferencia_id
              where ti.produto_id = _s.id and t.status = 'em_transito') then
    raise exception 'O cadastro "%" tem transferência a caminho. Espere a outra loja receber.', _s.sku;
  end if;
  _q := _s.estoque_atual;
  if _q <> 0 then
    -- custo médio ponderado no que fica
    _est := greatest(coalesce(_f.estoque_atual, 0), 0);
    if _q > 0 and _s.custo_unit is not null then
      update public.produtos
         set custo_unit = case when custo_unit is null or _est + _q <= 0 then _s.custo_unit
                               else round((_est * custo_unit + _q * _s.custo_unit) / (_est + _q), 2) end
       where id = _f.id;
    end if;
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_s.loja_id, _s.id, 'ajuste', -_q, _s.custo_unit, 'Juntado no cadastro ' || _f.sku || ' (era repetido)');
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_f.loja_id, _f.id, 'ajuste', _q, _s.custo_unit, 'Juntado do cadastro ' || _s.sku || ' · ' || left(_s.titulo, 80));
  end if;
  update public.produtos set ativo = false where id = _s.id;
  -- o que fica herda código de barras, foto e anúncio, se não tinha
  update public.produtos
     set codigo_barras = coalesce(codigo_barras, _s.codigo_barras),
         foto_url = coalesce(foto_url, _s.foto_url),
         ml_link = coalesce(ml_link, _s.ml_link)
   where id = _f.id;
  return (select estoque_atual from public.produtos where id = _f.id);
end $$;
revoke all on function public.juntar_produtos(uuid, uuid) from public, anon;
grant execute on function public.juntar_produtos(uuid, uuid) to authenticated;

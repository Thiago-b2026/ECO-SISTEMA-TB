-- Repetidos no pedido e no envio entre locais (cadastro único):
--  1) PDV: além da busca pelas palavras, mostra os PARECIDOS no Depósito e nas outras lojas (plural, "700 ML" = "700ml", ordem, …).
--  2) Ao enviar do Depósito/de uma loja (ou atender pedido): se a loja de destino já tem um cadastro parecido de OUTRO cadastro,
--     a tela pergunta "Usar o mesmo cadastro?"; sim = a ficha de origem passa a usar o cadastro da loja (nome e preço da loja) e o
--     estoque soma na ficha que a loja já tem, sem criar outra.

-- palavras do nome para comparar (igual à tela: sem acento e palavras vazias, número grudado na unidade, sem plural)
create or replace function public.palavras_produto(_t text)
returns text[] language sql immutable parallel safe set search_path = public as $$
  select coalesce(array_agg(distinct case when length(w) > 3 and w !~ '\d' then regexp_replace(w, 's$', '') else w end), '{}')
    from regexp_split_to_table(
           regexp_replace(public.normalizar_nome(coalesce(_t, '')), '(\d) (ml|l|g|kg|mg|w|v|cm|mm|m|pol|hz|mah|gb|tb|pcs|pc)( |$)', '\1\2\3', 'g'),
           '\s+') w
   where w <> '' and w not in ('de', 'da', 'do', 'das', 'dos', 'e', 'com', 'para', 'p', 'c', 'a', 'o', 'em', 'un', 'und', 'unid', 'cor', 'kit');
$$;

-- nota de 0 a 1: palavras em comum / todas; voltagem diferente (220 × 127/110) = 0
create or replace function public.nota_parecido(_a text[], _b text[])
returns numeric language sql immutable parallel safe as $$
  select case
    when (_a && array['220v', '220'] and _b && array['127v', '127', '110v', '110'])
      or (_b && array['220v', '220'] and _a && array['127v', '127', '110v', '110']) then 0
    when cardinality(_a) = 0 or cardinality(_b) = 0 then 0
    else (select count(*) from unnest(_a) x where x = any(_b))::numeric
         / (select count(*) from (select unnest(_a) union select unnest(_b)) u) end;
$$;

-- 1) PDV: parecidos com estoque no Depósito e nas outras lojas
create or replace function public.parecidos_outros_locais(_loja_id uuid, _termo text)
returns table (loja_id uuid, loja_nome text, produto_id uuid, titulo text, codigo_barras text, estoque numeric, preco_venda numeric, nota numeric)
language sql stable security definer set search_path = public as $$
  with t as (select public.palavras_produto(_termo) w)
  select p.loja_id, l.nome, p.id, p.titulo, p.codigo_barras, p.estoque_atual, p.preco_venda, round(public.nota_parecido(t.w, public.palavras_produto(p.titulo)), 2)
    from public.produtos p
    join public.lojas l on l.id = p.loja_id and l.ativo
    cross join t
   where public.pode_ver_loja(_loja_id)
     and cardinality(t.w) >= 2
     and p.loja_id <> _loja_id and p.ativo and p.estoque_atual > 0
     and p.titulo is not null
     and (select count(*) from unnest(t.w) x where x = any(public.palavras_produto(p.titulo))) >= 2
     and public.nota_parecido(t.w, public.palavras_produto(p.titulo)) >= 0.5
   order by 8 desc, l.nome
   limit 8;
$$;

-- 2) envio: para cada produto de origem sem ficha do mesmo cadastro no destino, o cadastro parecido que a loja de destino já tem
create or replace function public.parecidos_no_destino(_destino uuid, _produtos uuid[])
returns table (produto_id uuid, destino_id uuid, destino_sku text, destino_titulo text, destino_estoque numeric, destino_preco numeric, motivo text)
language sql stable security definer set search_path = public as $$
  select o.id, d.id, d.sku, d.titulo, d.estoque_atual, d.preco_venda, d.motivo
    from public.produtos o
    cross join lateral (
      select x.id, x.sku, x.titulo, x.estoque_atual, x.preco_venda,
             case when length(regexp_replace(coalesce(o.codigo_barras, ''), '\D', '', 'g')) >= 8
                       and regexp_replace(coalesce(x.codigo_barras, ''), '\D', '', 'g') = regexp_replace(o.codigo_barras, '\D', '', 'g') then 'mesmo código de barras'
                  when public.normalizar_nome(x.titulo) = public.normalizar_nome(o.titulo) then 'mesmo nome'
                  else 'nome parecido' end as motivo,
             case when length(regexp_replace(coalesce(o.codigo_barras, ''), '\D', '', 'g')) >= 8
                       and regexp_replace(coalesce(x.codigo_barras, ''), '\D', '', 'g') = regexp_replace(o.codigo_barras, '\D', '', 'g') then 2
                  when public.normalizar_nome(x.titulo) = public.normalizar_nome(o.titulo) then 1.5
                  else public.nota_parecido(public.palavras_produto(o.titulo), public.palavras_produto(x.titulo)) end as nota
        from public.produtos x
       where x.loja_id = _destino and x.ativo and x.catalogo_id <> o.catalogo_id
         and not (length(regexp_replace(coalesce(o.codigo_barras, ''), '\D', '', 'g')) >= 8
                  and length(regexp_replace(coalesce(x.codigo_barras, ''), '\D', '', 'g')) >= 8
                  and regexp_replace(x.codigo_barras, '\D', '', 'g') <> regexp_replace(o.codigo_barras, '\D', '', 'g'))
       order by nota desc limit 1
    ) d
   where o.id = any(_produtos)
     and public.pode_estoque() and public.pode_ver_loja(o.loja_id)
     and not exists (select 1 from public.produtos y where y.loja_id = _destino and y.catalogo_id = o.catalogo_id)
     and d.nota >= 0.6;
$$;

-- o mesmo para um pedido do PDV (o atendente pode não enxergar a loja que pediu)
create or replace function public.parecidos_do_pedido(_pedido uuid)
returns table (produto_id uuid, destino_id uuid, destino_sku text, destino_titulo text, destino_estoque numeric, destino_preco numeric, motivo text)
language sql stable security definer set search_path = public as $$
  select r.* from public.pedidos_estoque pe
   cross join lateral public.parecidos_no_destino(pe.loja_pedido, array[pe.produto_origem_id]) r
   where pe.id = _pedido and pe.status = 'pendente';
$$;

-- ligar ao cadastro da loja de destino antes de enviar (quem pode enviar daquela origem)
create or replace function public.vincular_catalogo_interno(_produto uuid, _ao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _p public.produtos; _a public.produtos; _velho uuid;
begin
  select * into _p from public.produtos where id = _produto;
  select * into _a from public.produtos where id = _ao;
  if _p.id is null or _a.id is null then
    raise exception 'Produto não encontrado.';
  end if;
  if _p.catalogo_id = _a.catalogo_id then return; end if;
  _velho := _p.catalogo_id;
  if exists (select 1 from public.produtos x join public.produtos y on y.loja_id = x.loja_id
              where x.catalogo_id = _velho and y.catalogo_id = _a.catalogo_id) then
    raise exception 'Os dois cadastros já têm ficha na mesma loja. Use Juntar dentro da loja primeiro.';
  end if;
  perform set_config('app.preco_auto', '1', true);
  update public.produtos
     set catalogo_id = _a.catalogo_id, titulo = _a.titulo, codigo_barras = coalesce(_a.codigo_barras, codigo_barras),
         categoria = coalesce(_a.categoria, categoria), marca = coalesce(_a.marca, marca), preco_venda = _a.preco_venda,
         preco_de = coalesce(_a.preco_de, preco_de), foto_url = coalesce(_a.foto_url, foto_url), ml_link = coalesce(_a.ml_link, ml_link),
         ncm = coalesce(_a.ncm, ncm), cest = coalesce(_a.cest, cest), cfop = coalesce(_a.cfop, cfop), origem = coalesce(_a.origem, origem),
         unidade = coalesce(_a.unidade, unidade), mercadologico_id = coalesce(_a.mercadologico_id, mercadologico_id)
   where catalogo_id = _velho;
  perform set_config('app.preco_auto', '', true);
  delete from public.produtos_nao_repetidos where (a = least(_produto, _ao) and b = greatest(_produto, _ao));
  delete from public.catalogo c where c.id = _velho and not exists (select 1 from public.produtos where catalogo_id = _velho);
end $$;
revoke all on function public.vincular_catalogo_interno(uuid, uuid) from public, anon, authenticated;

create or replace function public.ligar_para_transferir(_origem_produto uuid, _destino_produto uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _o public.produtos; _d public.produtos; _dep boolean;
begin
  select * into _o from public.produtos where id = _origem_produto;
  select * into _d from public.produtos where id = _destino_produto;
  if _o.id is null or _d.id is null or _o.loja_id = _d.loja_id then raise exception 'Produto não encontrado.'; end if;
  select deposito into _dep from public.lojas where id = _o.loja_id;
  if not (public.pode_estoque() and public.pode_ver_loja(_o.loja_id) and public.pode_ver_tela('pdv.transferencias')
          and (not coalesce(_dep, false) or public.pode_enviar_deposito())) then
    raise exception 'Sem permissão para enviar deste local.';
  end if;
  perform public.vincular_catalogo_interno(_o.id, _d.id);
end $$;

-- a tela "Possíveis repetidos" continua igual, agora usando a parte interna
create or replace function public.vincular_catalogo(_produto uuid, _ao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _p public.produtos; _a public.produtos;
begin
  if not public.pode_inativar_produto() then
    raise exception 'Sem permissão para ligar cadastros (precisa de "Inativar e reativar produto").';
  end if;
  select * into _p from public.produtos where id = _produto;
  select * into _a from public.produtos where id = _ao;
  if _p.id is null or _a.id is null or not (public.pode_ver_loja(_p.loja_id) and public.pode_ver_loja(_a.loja_id)) then
    raise exception 'Produto não encontrado.';
  end if;
  perform public.vincular_catalogo_interno(_produto, _ao);
end $$;

revoke all on function public.parecidos_outros_locais(uuid, text), public.parecidos_no_destino(uuid, uuid[]), public.parecidos_do_pedido(uuid),
  public.ligar_para_transferir(uuid, uuid) from public, anon;
grant execute on function public.parecidos_outros_locais(uuid, text), public.parecidos_no_destino(uuid, uuid[]), public.parecidos_do_pedido(uuid),
  public.ligar_para_transferir(uuid, uuid), public.palavras_produto(text), public.nota_parecido(text[], text[]) to authenticated;

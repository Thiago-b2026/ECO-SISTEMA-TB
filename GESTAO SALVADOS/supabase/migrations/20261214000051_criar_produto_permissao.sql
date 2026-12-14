-- CORREÇÃO: a 0050 refez criar_produto a partir da versão de 21/11 e voltou a exigir perfil de estoque.
-- Volta a regra da 0040 (02/12): perfil de estoque OU a flag "Cadastro de produto" (pode_cadastrar_produto).
create or replace function public.criar_produto(_loja_id uuid, _titulo text, _preco numeric, _quantidade numeric,
  _codigo_barras text default null, _categoria text default null, _custo numeric default null, _grade text default 'A',
  _forma text default 'avulso')
returns uuid language plpgsql security definer set search_path = public as $$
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

  insert into public.produtos (loja_id, sku, titulo, preco_venda, codigo_barras, categoria, custo_unit, grade, cadastro_origem)
  values (_loja_id, 'A' || nextval('public.produtos_sku_seq'), trim(_titulo), _preco, _ean, _categoria, _custo,
          coalesce(nullif(upper(trim(_grade)), ''), 'A'), _f)
  returning id into _pid;
  if coalesce(_quantidade, 0) > 0 then
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_loja_id, _pid, 'entrada', _quantidade, _custo, case when _f = 'planilha' then 'Cadastro por planilha' else 'Cadastro avulso' end);
  end if;
  return _pid;
end;
$$;

-- "Cadastro de produto" passa a valer pela PERMISSÃO, não só pelo perfil.
-- Antes: só admin, gerente e estoquista cadastravam (pode_estoque). Agora também quem tem a tela
-- "Cadastro de produto" (pdv.produtos) marcada E a área Produtos com "Inserir" (sem linha = tinha, padrão do sistema).
-- Vale para Produto avulso e Importar planilha. Na importação, somar estoque de produto já cadastrado é uma ENTRADA:
-- liberada pela mesma regra. Ajuste e perda continuam só com pode_estoque.
create or replace function public.pode_cadastrar_produto()
returns boolean language sql stable security definer set search_path = public as $$
  select public.pode_estoque()
      or (public.pode_ver_tela('pdv.produtos')
          and coalesce((select p.inserir from public.permissoes p where p.user_id = auth.uid() and p.modulo = 'produtos'), true));
$$;
revoke all on function public.pode_cadastrar_produto() from public, anon;
grant execute on function public.pode_cadastrar_produto() to authenticated;

CREATE OR REPLACE FUNCTION public.criar_produto(_loja_id uuid, _titulo text, _preco numeric, _quantidade numeric, _codigo_barras text DEFAULT NULL::text, _categoria text DEFAULT NULL::text, _custo numeric DEFAULT NULL::numeric, _grade text DEFAULT 'A'::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _pid uuid;
  _ean text := nullif(regexp_replace(coalesce(_codigo_barras, ''), '\D', '', 'g'), '');
  _dup public.produtos;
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

  insert into public.produtos (loja_id, sku, titulo, preco_venda, codigo_barras, categoria, custo_unit, grade)
  values (_loja_id, 'A' || nextval('public.produtos_sku_seq'), trim(_titulo), _preco, _ean, _categoria, _custo,
          coalesce(nullif(upper(trim(_grade)), ''), 'A'))
  returning id into _pid;
  if coalesce(_quantidade, 0) > 0 then
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_loja_id, _pid, 'entrada', _quantidade, _custo, 'Cadastro avulso');
  end if;
  return _pid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.movimentar_estoque(_produto_id uuid, _tipo mov_tipo, _quantidade numeric, _motivo text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _p public.produtos;
  _q numeric;
begin
  if not (public.pode_estoque() or (_tipo = 'entrada' and public.pode_cadastrar_produto())) then raise exception 'Sem permissão'; end if;
  if _tipo not in ('entrada', 'ajuste', 'perda', 'devolucao') then raise exception 'Tipo inválido para movimentação manual'; end if;
  if _quantidade is null or _quantidade = 0 then raise exception 'Quantidade inválida'; end if;
  if _tipo in ('ajuste', 'perda') and coalesce(trim(_motivo), '') = '' then raise exception 'Informe o motivo'; end if;
  select * into _p from public.produtos where id = _produto_id for update;
  if not found or not public.pode_ver_loja(_p.loja_id) then raise exception 'Produto não encontrado'; end if;
  _q := case when _tipo = 'perda' then -abs(_quantidade)
             when _tipo in ('entrada', 'devolucao') then abs(_quantidade)
             else _quantidade end;  -- ajuste: sinal informado
  if _p.estoque_atual + _q < 0 then raise exception 'Estoque ficaria negativo (atual: %)', _p.estoque_atual; end if;
  insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
  values (_p.loja_id, _p.id, _tipo, _q, _p.custo_unit, nullif(trim(_motivo), ''));
  return _p.estoque_atual + _q;
end;
$function$;

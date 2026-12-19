-- Frente de Caixa: informar a HORA da venda (só a hora; o dia é sempre hoje), para lançar venda que já aconteceu mais cedo.
--  - Ação especial nova 'vendas.editar_hora' (desligada até o admin marcar; admin sempre pode).
--  - finalizar_venda ganha _hora (opcional). Sem hora = agora, igual a antes. created_at guarda a hora real do lançamento.
--  - A venda continua no caixa aberto: o fechamento soma pelo caixa, não pela hora.

alter table public.permissoes_acoes drop constraint if exists permissoes_acoes_chave_check;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'vendas.editar', 'vendas.editar_hora', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.ver_custo', 'produtos.produtividade', 'dados.exportar'));

create or replace function public.pode_editar_hora_venda()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.permissoes_acoes a
                  where a.user_id = auth.uid() and a.chave = 'vendas.editar_hora' and a.permitido);
$$;
revoke all on function public.pode_editar_hora_venda() from public, anon;
grant execute on function public.pode_editar_hora_venda() to authenticated;

-- cópia da função do banco em 19/12/2026 + _hora (remove a versão de 5 parâmetros para não ficarem duas)
drop function if exists public.finalizar_venda(uuid, jsonb, jsonb, numeric, text);
CREATE OR REPLACE FUNCTION public.finalizar_venda(_loja_id uuid, _itens jsonb, _pagamentos jsonb, _desconto numeric DEFAULT 0, _observacao text DEFAULT NULL::text, _hora text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _caixa uuid; _venda uuid; _numero bigint; _it jsonb; _p public.produtos;
  _qtd numeric; _preco numeric; _desc_item numeric; _subtotal numeric := 0; _total numeric;
  _pago numeric := 0; _dinheiro numeric := 0; _troco numeric; _pg jsonb; _data timestamptz := now();
begin
  if not (public.pode_vender() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'; end if;
  select id into _caixa from public.caixas where loja_id = _loja_id and operador_id = auth.uid() and status = 'aberto';
  if _caixa is null then raise exception 'Abra o caixa antes de vender'; end if;
  -- hora informada no PDV: sempre no dia de HOJE (São Paulo), nunca no futuro
  if nullif(trim(_hora), '') is not null then
    if not public.pode_editar_hora_venda() then raise exception 'Sem permissão para alterar a hora da venda. Deixe a hora em branco ou peça ao administrador.'; end if;
    if trim(_hora) !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Hora inválida (use HH:MM)'; end if;
    _data := ((now() at time zone 'America/Sao_Paulo')::date + trim(_hora)::time) at time zone 'America/Sao_Paulo';
    if _data > now() then raise exception 'A hora da venda não pode ser no futuro'; end if;
  end if;
  if jsonb_array_length(coalesce(_itens, '[]')) = 0 then raise exception 'Venda sem itens'; end if;
  if jsonb_array_length(coalesce(_pagamentos, '[]')) = 0 then raise exception 'Informe o pagamento'; end if;

  for _it in select * from jsonb_array_elements(_itens) loop
    _qtd := (_it->>'quantidade')::numeric; _preco := (_it->>'preco_unit')::numeric; _desc_item := coalesce((_it->>'desconto')::numeric, 0);
    if _qtd is null or _qtd <= 0 or _preco is null or _preco < 0 or _desc_item < 0 then raise exception 'Item inválido'; end if;
    select * into _p from public.produtos where id = (_it->>'produto_id')::uuid and loja_id = _loja_id for update;
    if not found then raise exception 'Produto não encontrado nesta loja'; end if;
    if _p.estoque_atual < _qtd then raise exception 'Estoque insuficiente para "%" (disponível: %)', _p.titulo, _p.estoque_atual; end if;
    if _desc_item > _preco * _qtd then raise exception 'Desconto maior que o item "%"', _p.titulo; end if;
    _subtotal := _subtotal + round(_preco * _qtd - _desc_item, 2);
  end loop;
  _desconto := coalesce(_desconto, 0);
  if _desconto < 0 or _desconto > _subtotal then raise exception 'Desconto inválido'; end if;
  _total := _subtotal - _desconto;

  for _pg in select * from jsonb_array_elements(_pagamentos) loop
    if (_pg->>'valor')::numeric <= 0 then raise exception 'Pagamento com valor inválido'; end if;
    _pago := _pago + (_pg->>'valor')::numeric;
    if _pg->>'forma' = 'dinheiro' then _dinheiro := _dinheiro + (_pg->>'valor')::numeric; end if;
  end loop;
  if _pago < _total then raise exception 'Pagamento (%) menor que o total (%)', _pago, _total; end if;
  _troco := _pago - _total;
  if _troco > _dinheiro then raise exception 'Troco só pode sair de pagamento em dinheiro'; end if;

  insert into public.vendas (loja_id, caixa_id, vendedor_nome, subtotal, desconto, total, observacao, cliente_id, data_venda)
  values (_loja_id, _caixa, (select nome from public.profiles where id = auth.uid()), _subtotal, _desconto, _total,
          nullif(trim(_observacao), ''), null, _data)
  returning id, numero into _venda, _numero;

  for _it in select * from jsonb_array_elements(_itens) loop
    select * into _p from public.produtos where id = (_it->>'produto_id')::uuid;
    _qtd := (_it->>'quantidade')::numeric; _preco := (_it->>'preco_unit')::numeric; _desc_item := coalesce((_it->>'desconto')::numeric, 0);
    insert into public.venda_itens (venda_id, produto_id, descricao, quantidade, preco_unit, desconto, total, custo_unit)
    values (_venda, _p.id, _p.titulo, _qtd, _preco, _desc_item, round(_preco * _qtd - _desc_item, 2), _p.custo_unit);
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, venda_id, motivo)
    values (_loja_id, _p.id, 'venda', -_qtd, _p.custo_unit, _venda, 'Venda nº ' || _numero);
  end loop;

  for _pg in select * from jsonb_array_elements(_pagamentos) loop
    insert into public.venda_pagamentos (venda_id, forma, valor, troco, meio_id, parcelas)
    values (_venda, (_pg->>'forma')::public.forma_pagamento, (_pg->>'valor')::numeric,
            case when _pg->>'forma' = 'dinheiro' and _troco > 0 then least(_troco, (_pg->>'valor')::numeric) else 0 end,
            nullif(_pg->>'meio_id', '')::uuid,
              case when _pg->>'forma' = 'credito' then least(greatest(coalesce(nullif(_pg->>'parcelas', '')::int, 1), 1), 24) else 1 end);
    if _pg->>'forma' = 'dinheiro' then _troco := greatest(_troco - (_pg->>'valor')::numeric, 0); end if;
  end loop;

  return jsonb_build_object('id', _venda, 'numero', _numero, 'total', _total, 'troco', _pago - _total);
end;
$function$;

revoke all on function public.finalizar_venda(uuid, jsonb, jsonb, numeric, text, text) from public, anon;
grant execute on function public.finalizar_venda(uuid, jsonb, jsonb, numeric, text, text) to authenticated, service_role;

-- 1) Cadastro numa tela só (clientes, fornecedores, funcionários e usuários, marcados por flag na pessoa).
--    A tela separada "Cadastro de usuário" vira só uma permissão: ver o filtro "Usuários (login)" dentro do Cadastro.
-- REGRUPAMENTO_PDV (código da tela, grupo, nome, ordem)
update public.telas t set grupo = x.grupo, nome = x.nome, ordem = x.ordem
from (values
  ('pdv.pessoas',          'cadastros',  'Cadastro (clientes, fornecedores, funcionários)', 170),
  ('pdv.usuarios',         'cadastros',  'Cadastro: ver usuários e login',           175)
) as x(codigo, grupo, nome, ordem)
where t.codigo = x.codigo;
-- FIM_REGRUPAMENTO_PDV

-- 2) Venda retroativa: quantos MESES para trás cada pessoa pode lançar (permissoes_acoes.limite da ação
--    'vendas.retroativa'). Vazio = sem limite. Admin = sem limite. Antes era fixo em 30 dias: quem já tinha a
--    permissão fica com 1 mês, para nada mudar sem o administrador decidir.
update public.permissoes_acoes set limite = 1
 where chave = 'vendas.retroativa' and permitido and limite is null;

create or replace function public.limite_retroativa_meses(_user uuid default auth.uid())
returns int language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.user_roles r where r.user_id = _user and r.role = 'admin') then null
              else (select ceil(a.limite)::int from public.permissoes_acoes a where a.user_id = _user and a.chave = 'vendas.retroativa') end;
$$;
revoke all on function public.limite_retroativa_meses(uuid) from public, anon;
grant execute on function public.limite_retroativa_meses(uuid) to authenticated;

-- Primeiro instante permitido: hoje (fuso de São Paulo) menos N meses, à meia-noite.
create or replace function public.inicio_retroativa(_meses int)
returns timestamptz language sql stable set search_path = public as $$
  select ((now() at time zone 'America/Sao_Paulo')::date - make_interval(months => _meses))::timestamp at time zone 'America/Sao_Paulo';
$$;
grant execute on function public.inicio_retroativa(int) to authenticated;

CREATE OR REPLACE FUNCTION public.lancar_venda_retroativa(_loja_id uuid, _data_venda timestamp with time zone, _itens jsonb, _pagamentos jsonb, _desconto numeric DEFAULT 0, _motivo text DEFAULT NULL::text, _vendedor_nome text DEFAULT NULL::text, _observacao text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  _meses int;
  _venda uuid; _numero bigint; _it jsonb; _p public.produtos;
  _qtd numeric; _preco numeric; _desc_item numeric; _subtotal numeric := 0; _total numeric;
  _pago numeric := 0; _dinheiro numeric := 0; _troco numeric; _pg jsonb;
begin
  if not (public.pode_vender() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'; end if;
  if not public.pode_venda_retroativa() then raise exception 'Sem permissão para lançar venda retroativa (o administrador libera em Cadastro → Login e permissões).'; end if;
  if _data_venda is null then raise exception 'Informe a data e a hora da venda'; end if;
  if _data_venda > now() + interval '1 minute' then raise exception 'A data da venda não pode ser no futuro'; end if;
  _meses := public.limite_retroativa_meses();
  if _meses is not null and _data_venda < public.inicio_retroativa(_meses) then
    raise exception '%', format('Venda retroativa só até %s %s para trás (a partir de %s). Peça ao administrador para aumentar o seu limite.',
      _meses, case when _meses = 1 then 'mês' else 'meses' end, to_char(public.inicio_retroativa(_meses) at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'));
  end if;
  if coalesce(trim(_motivo), '') = '' then raise exception 'Informe o motivo da venda retroativa'; end if;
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

  -- sem caixa: o dinheiro já foi contado no dia; relatórios e financeiro usam data_venda
  insert into public.vendas (loja_id, caixa_id, vendedor_nome, subtotal, desconto, total, observacao, data_venda, retroativa, motivo_retroativa)
  values (_loja_id, null, coalesce(nullif(trim(_vendedor_nome), ''), (select nome from public.profiles where id = auth.uid())),
          _subtotal, _desconto, _total, nullif(trim(_observacao), ''), _data_venda, true, trim(_motivo))
  returning id, numero into _venda, _numero;

  for _it in select * from jsonb_array_elements(_itens) loop
    select * into _p from public.produtos where id = (_it->>'produto_id')::uuid;
    _qtd := (_it->>'quantidade')::numeric; _preco := (_it->>'preco_unit')::numeric; _desc_item := coalesce((_it->>'desconto')::numeric, 0);
    insert into public.venda_itens (venda_id, produto_id, descricao, quantidade, preco_unit, desconto, total, custo_unit)
    values (_venda, _p.id, _p.titulo, _qtd, _preco, _desc_item, round(_preco * _qtd - _desc_item, 2), _p.custo_unit);
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, venda_id, motivo)
    values (_loja_id, _p.id, 'venda', -_qtd, _p.custo_unit, _venda, 'Venda retroativa nº ' || _numero);
  end loop;

  for _pg in select * from jsonb_array_elements(_pagamentos) loop
    insert into public.venda_pagamentos (venda_id, forma, valor, troco, meio_id)
    values (_venda, (_pg->>'forma')::public.forma_pagamento, (_pg->>'valor')::numeric,
            case when _pg->>'forma' = 'dinheiro' and _troco > 0 then least(_troco, (_pg->>'valor')::numeric) else 0 end,
            nullif(_pg->>'meio_id', '')::uuid);
    if _pg->>'forma' = 'dinheiro' then _troco := greatest(_troco - (_pg->>'valor')::numeric, 0); end if;
  end loop;

  return jsonb_build_object('id', _venda, 'numero', _numero, 'total', _total, 'troco', _pago - _total);
end;
$function$;

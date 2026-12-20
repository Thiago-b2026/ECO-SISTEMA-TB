-- Cadastro único – Fase 2: enviar do Depósito para as lojas.
-- O Depósito já funciona como um local: o PDV mostra o estoque dele e o vendedor pede (pedidos_estoque); quem cuida do estoque
-- envia por transferência e a loja confirma o recebimento. Aqui entra a permissão própria "Enviar do Depósito para as lojas"
-- (restrita; admin sempre; gerente e estoquista que já enxergam o Depósito ganham marcada): vale para transferir do Depósito e
-- para ver/responder os pedidos feitos ao Depósito.

alter table public.permissoes_acoes drop constraint if exists permissoes_acoes_chave_check;
alter table public.permissoes_acoes add constraint permissoes_acoes_chave_check check (chave in (
  'vendas.cancelar', 'vendas.desconto', 'vendas.retroativa', 'vendas.autorizar_desconto', 'vendas.editar', 'vendas.editar_hora', 'caixa.sangria', 'caixa.suprimento',
  'produtos.alterar_preco', 'produtos.ajustar_estoque', 'produtos.inativar', 'produtos.ver_custo', 'produtos.produtividade', 'dados.exportar',
  'produtos.autorizar_preco', 'produtos.enviar_deposito'));
insert into public.permissoes_acoes (user_id, chave, permitido)
select distinct ul.user_id, 'produtos.enviar_deposito', true
  from public.usuario_lojas ul
  join public.lojas l on l.id = ul.loja_id and l.deposito
  join public.user_roles ur on ur.user_id = ul.user_id and ur.role::text in ('gerente', 'estoquista')
 where not exists (select 1 from public.permissoes_acoes a where a.user_id = ul.user_id and a.chave = 'produtos.enviar_deposito');

create or replace function public.pode_enviar_deposito()
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or (public.pode_estoque()
          and exists (select 1 from public.permissoes_acoes a where a.user_id = auth.uid() and a.chave = 'produtos.enviar_deposito' and a.permitido));
$$;
revoke all on function public.pode_enviar_deposito() from public, anon;
grant execute on function public.pode_enviar_deposito() to authenticated;

-- copiadas do banco em 20/12; só entrou a regra do Depósito
CREATE OR REPLACE FUNCTION public.enviar_transferencia(_origem uuid, _destino uuid, _itens jsonb, _obs text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare _t uuid; _num bigint; _it jsonb; _p public.produtos; _q numeric;
begin
  if not (public.pode_estoque() and public.pode_ver_loja(_origem)) then raise exception 'Sem permissão na loja de origem'; end if;
  if _origem = _destino then raise exception 'Origem e destino iguais'; end if;
  if exists (select 1 from public.lojas where id = _origem and deposito) and not public.pode_enviar_deposito() then
    raise exception 'Sem permissão para enviar do Depósito para as lojas (peça ao administrador a permissão "Enviar do Depósito para as lojas").';
  end if;
  if not exists (select 1 from public.lojas where id = _destino and ativo) then raise exception 'Loja de destino inválida'; end if;
  if jsonb_array_length(coalesce(_itens, '[]')) = 0 then raise exception 'Nenhum item'; end if;
  insert into public.transferencias (loja_origem, loja_destino, observacao) values (_origem, _destino, nullif(trim(_obs), ''))
  returning id, numero into _t, _num;
  for _it in select * from jsonb_array_elements(_itens) loop
    _q := (_it->>'quantidade')::numeric;
    select * into _p from public.produtos where id = (_it->>'produto_id')::uuid and loja_id = _origem for update;
    if not found then raise exception 'Produto não está na loja de origem'; end if;
    if _q is null or _q <= 0 or _q > _p.estoque_atual then raise exception 'Quantidade inválida para "%" (estoque %)', _p.titulo, _p.estoque_atual; end if;
    insert into public.transferencia_itens (transferencia_id, produto_id, quantidade) values (_t, _p.id, _q);
    insert into public.stock_movements (loja_id, produto_id, tipo, quantidade, custo_unit, motivo)
    values (_origem, _p.id, 'transferencia_saida', -_q, _p.custo_unit, 'Transferência nº ' || _num);
  end loop;
  return _num;
end;
$function$;

CREATE OR REPLACE FUNCTION public.responder_pedido_estoque(_id uuid, _transferir boolean, _quantidade numeric DEFAULT NULL::numeric)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare pe public.pedidos_estoque; _q numeric; _num bigint; _tid uuid; _nome text;
begin
  select * into pe from public.pedidos_estoque where id = _id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if pe.status <> 'pendente' then raise exception 'Este pedido já foi respondido ou cancelado.'; end if;
  if not (public.pode_estoque() and public.pode_ver_loja(pe.loja_origem) and public.pode_ver_tela('pdv.transferencias')) then
    raise exception 'Só quem cuida do estoque da loja que tem o produto (com a permissão Transferências) pode responder.';
  end if;
  if exists (select 1 from public.lojas where id = pe.loja_origem and deposito) and not public.pode_enviar_deposito() then
    raise exception 'Só quem tem a permissão "Enviar do Depósito para as lojas" responde pedidos do Depósito.';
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
end $function$;

CREATE OR REPLACE FUNCTION public.pedidos_estoque_painel()
 RETURNS TABLE(id uuid, loja_pedido_nome text, loja_origem_nome text, solicitante_nome text, titulo text, quantidade numeric, estoque_atual numeric, observacao text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select pe.id, lp.nome, lo.nome, ps.nome, pe.titulo, pe.quantidade, p.estoque_atual, pe.observacao, pe.created_at
    from public.pedidos_estoque pe
    join public.lojas lp on lp.id = pe.loja_pedido
    join public.lojas lo on lo.id = pe.loja_origem
    join public.produtos p on p.id = pe.produto_origem_id
    left join public.profiles ps on ps.id = pe.solicitante
   where pe.status = 'pendente' and pe.created_at > now() - interval '3 days'
     and public.pode_estoque() and public.pode_ver_loja(pe.loja_origem) and public.pode_ver_tela('pdv.transferencias')
     and (not lo.deposito or public.pode_enviar_deposito())
   order by pe.created_at
   limit 30;
$function$;

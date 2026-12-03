-- Auditoria: nas ALTERAÇÕES o registro_id e a loja ficavam vazios.
-- Causa: o gatilho reduzia "antes/depois" aos campos que mudaram e só DEPOIS lia o id e a loja (que não mudam,
-- então já tinham saído). Por isso a tela mostrava um código no lugar do nº da venda ou do nome do produto.
-- Correção: lê id e loja da linha inteira, antes de reduzir. Nada mais muda no que é gravado.
create or replace function public.registra_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  _antes jsonb; _depois jsonb; _campos text[]; _loja uuid; _id text; _k text;
  _ignorar text[] := array['updated_at', 'estoque_atual'];
begin
  if tg_op <> 'INSERT' then _antes := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then _depois := to_jsonb(new); end if;
  -- id e loja da linha inteira (antes de guardar só o que mudou)
  _id := coalesce(_depois ->> 'id', _antes ->> 'id', coalesce(_depois, _antes) ->> 'user_id');
  begin
    _loja := coalesce((_depois ->> 'loja_id')::uuid, (_antes ->> 'loja_id')::uuid);
  exception when others then _loja := null;
  end;
  if tg_op = 'UPDATE' then
    select array_agg(k) into _campos from jsonb_object_keys(_depois) k
     where (_antes -> k) is distinct from (_depois -> k) and not (k = any(_ignorar));
    if _campos is null then return new; end if;   -- nada relevante mudou
    -- guarda só o que mudou
    select jsonb_object_agg(k, _antes -> k), jsonb_object_agg(k, _depois -> k) into _antes, _depois from unnest(_campos) k;
  end if;
  insert into public.auditoria (user_id, usuario, loja_id, tabela, registro_id, acao, antes, depois, campos)
  values (auth.uid(), (select nome from public.profiles where id = auth.uid()), _loja, tg_table_name, _id,
          case tg_op when 'INSERT' then 'inserir' when 'UPDATE' then 'alterar' else 'excluir' end, _antes, _depois, _campos);
  return coalesce(new, old);
end;
$$;

-- Vendas canceladas já gravadas sem id: acha a venda pela data/hora exata do cancelamento e por quem cancelou
-- (só quando há exatamente uma venda assim). Só preenche o que estava vazio.
with canc as (   -- vendas canceladas (poucas), com o instante do cancelamento único
  select v.id, v.loja_id, v.cancelado_em, v.cancelado_por
    from public.vendas v
   where v.cancelado_em is not null
     and v.cancelado_em in (select cancelado_em from public.vendas where cancelado_em is not null group by 1 having count(*) = 1)
), aud as (
  select a.id, (a.depois ->> 'cancelado_em')::timestamptz as quando, a.depois ->> 'cancelado_por' as por
    from public.auditoria a
   where a.tabela = 'vendas' and a.acao = 'alterar' and a.registro_id is null and a.depois ? 'cancelado_em'
     and a.depois ->> 'cancelado_em' is not null
)
update public.auditoria a
   set registro_id = c.id::text, loja_id = coalesce(a.loja_id, c.loja_id)
  from aud x join canc c on c.cancelado_em = x.quando and c.cancelado_por::text is not distinct from x.por
 where a.id = x.id;

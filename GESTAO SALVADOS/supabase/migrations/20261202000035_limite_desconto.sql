-- Limite de desconto por colaborador (%), definido pelo admin em Pessoas → Login e permissões → "Dar desconto na venda".
--  - permissoes_acoes.limite: só usado na chave 'vendas.desconto'. NULL = sem limite (como era antes). 0 a 100.
--  - limite_desconto_pct(): limite de quem está logado. Admin = 100; sem a permissão de desconto = 0.
--  - Trava no banco (vale no PDV e na venda retroativa): no fim da transação da venda, soma o desconto dos itens
--    e o da venda e compara com o valor bruto (preço x quantidade). Vendas importadas do sistema antigo não passam aqui.

alter table public.permissoes_acoes
  add column if not exists limite numeric(5,2) check (limite is null or (limite >= 0 and limite <= 100));

create or replace function public.limite_desconto_pct(_user uuid default auth.uid())
returns numeric language sql stable security definer set search_path = public as $$
  select case
    when _user is null then 100
    when exists (select 1 from public.user_roles r where r.user_id = _user and r.role = 'admin') then 100
    when coalesce((select a.permitido from public.permissoes_acoes a where a.user_id = _user and a.chave = 'vendas.desconto'), true) = false then 0
    else coalesce((select a.limite from public.permissoes_acoes a where a.user_id = _user and a.chave = 'vendas.desconto'), 100)
  end;
$$;

create or replace function public.trava_limite_desconto()
returns trigger language plpgsql security definer set search_path = public as $$
declare _bruto numeric; _desc numeric; _lim numeric; _pct numeric;
begin
  if auth.uid() is null or coalesce(new.origem, 'pdv') = 'legado' then return null; end if;
  select coalesce(sum(i.preco_unit * i.quantidade), 0), coalesce(sum(i.desconto), 0)
    into _bruto, _desc
    from public.venda_itens i where i.venda_id = new.id;
  _desc := _desc + coalesce(new.desconto, 0);
  if _desc <= 0 or _bruto <= 0 then return null; end if;
  _lim := public.limite_desconto_pct(auth.uid());
  _pct := round(_desc / _bruto * 100, 2);
  if _pct > _lim then
    if _lim = 0 then
      raise exception 'Sem permissão para dar desconto. Peça a um gerente.';
    end if;
    raise exception '%', format('Desconto de %s%% passa do seu limite de %s%%. Peça a um gerente.',
      replace(rtrim(rtrim(_pct::text, '0'), '.'), '.', ','), replace(rtrim(rtrim(_lim::text, '0'), '.'), '.', ','));
  end if;
  return null;
end $$;

drop trigger if exists trg_limite_desconto on public.vendas;
create constraint trigger trg_limite_desconto
  after insert on public.vendas
  deferrable initially deferred
  for each row execute function public.trava_limite_desconto();

revoke all on function public.limite_desconto_pct(uuid) from public, anon;
grant execute on function public.limite_desconto_pct(uuid) to authenticated;
revoke all on function public.trava_limite_desconto() from public, anon;

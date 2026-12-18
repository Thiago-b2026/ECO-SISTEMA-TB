-- Tela nova "Auditoria e produtividade" (17/12/2026), no grupo Dashboard: o que cada usuário lançou/alterou/excluiu,
-- quanto produziu por dia e o tempo ativo. Só vê quem tiver a flag da tela (o admin sempre vê). Ninguém ganha a tela sozinho.

insert into public.telas (codigo, nome, app, grupo, rota, ordem, somente_admin) values
  ('pdv.auditoria',        'Auditoria e produtividade',               'pdv', 'dashboard',   '/auditoria',        25, false)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, rota = excluded.rota, ordem = excluded.ordem, somente_admin = excluded.somente_admin;

-- REGRUPAMENTO_PDV (código da tela, grupo, nome, ordem)
update public.telas t set grupo = x.grupo, nome = x.nome, ordem = x.ordem
from (values
  ('pdv.auditoria',        'dashboard',  'Auditoria e produtividade',                25)
) as x(codigo, grupo, nome, ordem)
where t.codigo = x.codigo;
-- FIM_REGRUPAMENTO_PDV

-- Acesso padrão: só o admin (que já vê tudo). Os demais só com a flag marcada pelo admin.
with _regra_tela (codigo, perfis, area) as (values
  ('pdv.auditoria',        array['admin'],                                    null)
)
insert into public.usuario_telas (user_id, tela_codigo, permitido, atualizado_por)
select ur.user_id, r.codigo, true, null
from public.user_roles ur cross join _regra_tela r
where ur.role::text = any (r.perfis)
on conflict (user_id, tela_codigo) do nothing;

insert into public.tela_acoes (tela_codigo, acao)
select x.t, unnest(x.a) from (values
  ('pdv.auditoria',        array['ver','exportar'])
) as x(t, a)
on conflict do nothing;

-- Quem tem a tela lê a auditoria (das lojas que ele vê; registros sem loja, como permissões, também)
drop policy if exists "auditoria: tela lê" on public.auditoria;
create policy "auditoria: tela lê" on public.auditoria for select
  using (auth.uid() is not null and public.pode_ver_tela('pdv.auditoria') and (loja_id is null or public.pode_ver_loja(loja_id)));

-- Produtividade e tempo por usuário e por dia. Itens de lote criados não entram na auditoria (só exclusões), então
-- vêm direto de lote_itens (operador). Tempo ativo = soma dos intervalos entre ações do mesmo dia de até 15 minutos.
create or replace function public.auditoria_produtividade(_de date, _ate date, _loja_id uuid default null)
returns table (dia date, user_id uuid, usuario text, acoes bigint, primeira timestamptz, ultima timestamptz, minutos_ativos integer,
               produtos bigint, itens_lote bigint, vendas bigint, financeiro bigint, alteracoes bigint, exclusoes bigint)
language sql stable security definer set search_path to 'public' as $$
  with lim as (
    select (_de::timestamp at time zone 'America/Sao_Paulo') as ini, ((_ate + 1)::timestamp at time zone 'America/Sao_Paulo') as fim
  ),
  ev as (
    select a.user_id as uid, a.quando as t, a.tabela, a.acao
      from public.auditoria a, lim
     where a.user_id is not null and a.quando >= lim.ini and a.quando < lim.fim
       and (_loja_id is null or a.loja_id = _loja_id)
       and (a.loja_id is null or public.pode_ver_loja(a.loja_id))
       and not (a.tabela = 'lote_itens' and a.acao = 'inserir')
    union all
    select li.operador_id, li.created_at, 'lote_itens', 'inserir'
      from public.lote_itens li join public.lotes l on l.id = li.lote_id, lim
     where li.operador_id is not null and li.created_at >= lim.ini and li.created_at < lim.fim
       and (_loja_id is null or l.loja_id = _loja_id) and public.pode_ver_loja(l.loja_id)
  ),
  d as (
    select ev.*, (ev.t at time zone 'America/Sao_Paulo')::date as dia,
           ev.t - lag(ev.t) over (partition by ev.uid, (ev.t at time zone 'America/Sao_Paulo')::date order by ev.t) as gap
      from ev
  )
  select d.dia, d.uid, coalesce(pr.nome, '(sem nome)'), count(*), min(d.t), max(d.t),
         coalesce(round(extract(epoch from sum(d.gap) filter (where d.gap <= interval '15 minutes')) / 60), 0)::integer,
         count(*) filter (where d.tabela = 'produtos' and d.acao = 'inserir'),
         count(*) filter (where d.tabela = 'lote_itens' and d.acao = 'inserir'),
         count(*) filter (where d.tabela = 'vendas' and d.acao = 'inserir'),
         count(*) filter (where d.tabela = 'lancamentos'),
         count(*) filter (where d.acao = 'alterar'),
         count(*) filter (where d.acao = 'excluir')
    from d left join public.profiles pr on pr.id = d.uid
   where auth.uid() is not null and public.pode_ver_tela('pdv.auditoria')
   group by 1, 2, 3
   order by 1 desc, 4 desc;
$$;
revoke all on function public.auditoria_produtividade(date, date, uuid) from public, anon;
grant execute on function public.auditoria_produtividade(date, date, uuid) to authenticated;

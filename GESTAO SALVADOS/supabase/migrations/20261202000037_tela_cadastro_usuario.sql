-- Separa, no grupo "Cadastro de usuários" do PDV, duas telas com flag própria no editor de permissões:
--  - pdv.pessoas  → "Cadastro de pessoas"  (clientes, fornecedores, funcionários)      rota /pessoas
--  - pdv.usuarios → "Cadastro de usuário"  (lista de quem tem login de acesso)         rota /cadastro-usuarios
-- Criar login e dar permissões continua sendo só do admin (aba LOGIN E PERMISSÕES).
-- Ninguém perde acesso: quem já tinha "Pessoas" marcada ganha também "Cadastro de usuário" com o mesmo valor.

insert into public.telas (codigo, nome, app, grupo, rota, ordem, somente_admin) values
  ('pdv.usuarios',         'Cadastro de usuário',                     'pdv', 'cadastros',   '/cadastro-usuarios', 175, false)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, rota = excluded.rota, ordem = excluded.ordem, somente_admin = excluded.somente_admin;

-- REGRUPAMENTO_PDV (código da tela, grupo, nome, ordem)
update public.telas t set grupo = x.grupo, nome = x.nome, ordem = x.ordem
from (values
  ('pdv.pessoas',          'cadastros',  'Cadastro de pessoas',                      170),
  ('pdv.usuarios',         'cadastros',  'Cadastro de usuário',                      175)
) as x(codigo, grupo, nome, ordem)
where t.codigo = x.codigo;
-- FIM_REGRUPAMENTO_PDV

-- Mesmo acesso padrão de "Pessoas" (perfil admin, área pessoas)
with _regra_tela (codigo, perfis, area) as (values
  ('pdv.usuarios',         array['admin'],                                    'pessoas')
)
insert into public.usuario_telas (user_id, tela_codigo, permitido, atualizado_por)
select ut.user_id, r.codigo, ut.permitido, null
from public.usuario_telas ut
cross join _regra_tela r
where ut.tela_codigo = 'pdv.pessoas'
on conflict (user_id, tela_codigo) do nothing;

insert into public.tela_acoes (tela_codigo, acao)
select x.t, unnest(x.a) from (values
  ('pdv.usuarios',         array['ver','editar','exportar'])
) as x(t, a)
on conflict do nothing;

insert into public.usuario_permissoes (user_id, unidade_id, tela_codigo, acao, permitido, atualizado_por)
select up.user_id, up.unidade_id, 'pdv.usuarios', up.acao, up.permitido, null
from public.usuario_permissoes up
where up.tela_codigo = 'pdv.pessoas'
  and exists (select 1 from public.tela_acoes ta where ta.tela_codigo = 'pdv.usuarios' and ta.acao = up.acao)
on conflict do nothing;

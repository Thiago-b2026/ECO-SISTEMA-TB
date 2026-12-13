-- Tela nova "Estoque" (aba ESTOQUE em Produtos, ao lado de Cadastro, Mercadológico, Lotes, Etiquetas e Transferências):
-- ver o estoque de cada produto e fazer entrada, balanço, perda e transferência. Flag própria no editor de permissões
-- (grupo "Produtos e estoque"). Ninguém ganha nem perde acesso de forma diferente: começa igual a "Transferências"
-- (mesmo perfil de estoque), quem tinha Transferências marcada ganha Estoque com o mesmo valor.

insert into public.telas (codigo, nome, app, grupo, rota, ordem, somente_admin) values
  ('pdv.estoque',          'Estoque',                                 'pdv', 'produtos',    '/estoque',          55, false)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, rota = excluded.rota, ordem = excluded.ordem, somente_admin = excluded.somente_admin;

-- REGRUPAMENTO_PDV (código da tela, grupo, nome, ordem)
update public.telas t set grupo = x.grupo, nome = x.nome, ordem = x.ordem
from (values
  ('pdv.estoque',          'produtos',   'Estoque',                                  55)
) as x(codigo, grupo, nome, ordem)
where t.codigo = x.codigo;
-- FIM_REGRUPAMENTO_PDV

-- Mesmo acesso padrão de "Transferências" (perfis de estoque, área produtos)
with _regra_tela (codigo, perfis, area) as (values
  ('pdv.estoque',          array['admin','gerente','estoquista'],             'produtos')
)
insert into public.usuario_telas (user_id, tela_codigo, permitido, atualizado_por)
select ut.user_id, r.codigo, ut.permitido, null
from public.usuario_telas ut
cross join _regra_tela r
where ut.tela_codigo = 'pdv.transferencias'
on conflict (user_id, tela_codigo) do nothing;

insert into public.tela_acoes (tela_codigo, acao)
select x.t, unnest(x.a) from (values
  ('pdv.estoque',          array['ver','inserir','editar'])
) as x(t, a)
on conflict do nothing;

insert into public.usuario_permissoes (user_id, unidade_id, tela_codigo, acao, permitido, atualizado_por)
select up.user_id, up.unidade_id, 'pdv.estoque', up.acao, up.permitido, null
from public.usuario_permissoes up
where up.tela_codigo = 'pdv.transferencias'
  and exists (select 1 from public.tela_acoes ta where ta.tela_codigo = 'pdv.estoque' and ta.acao = up.acao)
on conflict do nothing;

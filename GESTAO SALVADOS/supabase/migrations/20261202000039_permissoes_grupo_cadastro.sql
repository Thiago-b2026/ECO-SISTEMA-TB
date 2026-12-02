-- Editor de permissões (PDV e Portal): um grupo só, "Cadastro", com 4 flags:
--   Cadastro de cliente, fornecedor e funcionário (pdv.pessoas) · Cadastro de usuário e login (pdv.usuarios)
--   Cadastro de produto (pdv.produtos) · Cadastro de empresa (pdv.lojas — deixa de ser só do admin e ganha flag)
-- O menu lateral do PDV não muda (continua "Cadastro de produtos" e "Cadastro de usuários").
-- Ninguém ganha acesso: Cadastro de empresa nasce desmarcado para todos (tela sem flag = bloqueada).
-- Criar empresa continua só do admin no banco; o gerente edita os dados da empresa dele (regra que já existia).
insert into public.grupos (sistema, codigo, nome, ordem) values
  ('pdv', 'cadastros',  'Cadastro', 35),
  ('pdv', 'produtos',   'Produtos e estoque', 30)
on conflict (sistema, codigo) do update set nome = excluded.nome, ordem = excluded.ordem;

insert into public.telas (codigo, nome, app, grupo, rota, ordem, somente_admin) values
  ('pdv.lojas',            'Cadastro de empresa',                     'pdv', 'cadastros',   '/lojas',            177, false)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, ordem = excluded.ordem, somente_admin = excluded.somente_admin;

-- REGRUPAMENTO_PDV (código da tela, grupo, nome, ordem)
update public.telas t set grupo = x.grupo, nome = x.nome, ordem = x.ordem
from (values
  ('pdv.pessoas',          'cadastros',  'Cadastro de cliente, fornecedor e funcionário', 170),
  ('pdv.usuarios',         'cadastros',  'Cadastro de usuário e login',              175),
  ('pdv.produtos',         'cadastros',  'Cadastro de produto',                      176),
  ('pdv.lojas',            'cadastros',  'Cadastro de empresa',                      177)
) as x(codigo, grupo, nome, ordem)
where t.codigo = x.codigo;
-- FIM_REGRUPAMENTO_PDV

-- Acesso padrão de Cadastro de empresa: só o admin (que já vê tudo). Grava "desmarcado" para os demais.
with _regra_tela (codigo, perfis, area) as (values
  ('pdv.lojas',            array['admin'],                                    null)
)
insert into public.usuario_telas (user_id, tela_codigo, permitido, atualizado_por)
select ur.user_id, r.codigo, false, null
from public.user_roles ur
cross join _regra_tela r
where ur.role <> 'admin'
on conflict (user_id, tela_codigo) do nothing;

-- =====================================================================
-- MARKETING entra no Ecossistema TB (sistema → grupo → telas). Quadro DENTRO do Portal (/marketing).
-- Regra do CLAUDE.md da raiz, passo 4. Espelho no front: src/lib/telas.ts (o npm test confere).
-- As tabelas do próprio sistema ficam em "MARKETING/supabase/migrations/20261220000001_marketing_schema.sql".
-- NÃO APLICAR sem OK do usuário. Aplicar (pasta GESTAO SALVADOS) com:
--   npx -y supabase@3.0.0 db query --remote=blqgmueqsqqpflorusrm --yes -f "supabase/migrations/20261220000072_marketing_telas.sql"
--  - Telas sem flag = bloqueadas: o admin libera em Permissões.
--  - marketing.locutor: criar e ouvir locuções. marketing.vozes: modelar (clonar) e cadastrar vozes.
-- =====================================================================

insert into public.sistemas (codigo, nome, url, ordem, ativo) values
  ('marketing', 'Marketing', 'https://portal-grupotb.vercel.app/marketing', 55, true)
on conflict (codigo) do update set nome = excluded.nome, url = excluded.url, ordem = excluded.ordem, ativo = true;

insert into public.grupos (sistema, codigo, nome, ordem) values
  ('marketing', 'audio', 'Áudio e locução', 10)
on conflict (sistema, codigo) do update set nome = excluded.nome, ordem = excluded.ordem;

insert into public.telas (codigo, nome, app, grupo, rota, ordem, somente_admin) values
  ('marketing.locutor', 'Locutor de Supermercado', 'marketing', 'audio', '/marketing/locutor',       10, false),
  ('marketing.vozes',   'Modelar vozes',           'marketing', 'audio', '/marketing/vozes', 20, false)
on conflict (codigo) do update set nome = excluded.nome, grupo = excluded.grupo, rota = excluded.rota,
  ordem = excluded.ordem, somente_admin = excluded.somente_admin, ativo = true;

insert into public.tela_acoes (tela_codigo, acao)
select t, unnest(a) from (values
  ('marketing.locutor', array['ver', 'inserir']),
  ('marketing.vozes',   array['ver', 'inserir', 'excluir'])
) as x(t, a)
on conflict do nothing;

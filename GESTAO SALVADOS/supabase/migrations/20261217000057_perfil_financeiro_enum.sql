-- Perfil novo "financeiro" (17/12/2026). Fica sozinho nesta migration: o Postgres só deixa USAR um valor novo
-- de enum depois que o ALTER TYPE foi gravado. As regras do perfil estão na 0058.
alter type public.app_role add value if not exists 'financeiro';

-- =====================================================================
-- MARKETING – vozes do Google Cloud (Text-to-Speech), 21/12/2026
-- O cadastro na Azure travou nos códigos de verificação da Microsoft; o Thiago preferiu o Google
-- (entra com a conta Google; faixa grátis mensal). Azure e ElevenLabs continuam aceitos.
-- Aplicar (pasta MARKETING) com:
--   npx -y supabase@3.0.0 db query --remote=blqgmueqsqqpflorusrm --yes -f "supabase/migrations/20261221000003_vozes_google.sql"
-- =====================================================================

alter table marketing.vozes drop constraint if exists vozes_provedor_check;
alter table marketing.vozes add constraint vozes_provedor_check check (provedor in ('elevenlabs', 'azure', 'google'));

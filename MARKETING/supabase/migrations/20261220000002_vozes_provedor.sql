-- =====================================================================
-- MARKETING – vozes de mais de um serviço (20/12/2026)
-- O Thiago decidiu começar com voz GRÁTIS: Microsoft Azure (faixa grátis, uso comercial permitido).
-- A ElevenLabs fica para a voz modelada (plano pago), quando ele quiser.
-- Aplicar (pasta MARKETING) com:
--   npx -y supabase@3.0.0 db query --remote=blqgmueqsqqpflorusrm --yes -f "supabase/migrations/20261220000002_vozes_provedor.sql"
-- =====================================================================

alter table marketing.vozes
  add column if not exists provedor text not null default 'elevenlabs';

alter table marketing.vozes drop constraint if exists vozes_provedor_check;
alter table marketing.vozes add constraint vozes_provedor_check check (provedor in ('elevenlabs', 'azure'));

-- a mesma voz (id) pode existir em serviços diferentes: a chave única passa a ser provedor + voice_id
alter table marketing.vozes drop constraint if exists vozes_voice_id_key;
create unique index if not exists vozes_provedor_voice_idx on marketing.vozes (provedor, voice_id);

-- voz modelada (clonada) só existe na ElevenLabs
alter table marketing.vozes drop constraint if exists voz_modelada_elevenlabs;
alter table marketing.vozes add constraint voz_modelada_elevenlabs check (origem = 'pronta' or provedor = 'elevenlabs');

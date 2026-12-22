-- =====================================================================
-- MARKETING (quadro do Portal) – schema próprio "marketing"
-- Primeiro cartão: LOCUTOR DE SUPERMERCADO (texto colado → roteiro → voz → MP3).
-- Aplicar ANTES de "GESTAO SALVADOS/supabase/migrations/20261220000072_marketing_telas.sql"? Não precisa:
-- esta usa pode_ver_tela() com o código da tela; a ordem entre as duas não importa.
-- NÃO APLICAR sem OK do usuário. Aplicar (pasta MARKETING) com:
--   npx -y supabase@3.0.0 db query --remote=blqgmueqsqqpflorusrm --yes -f "supabase/migrations/20261220000001_marketing_schema.sql"
-- Depois: Supabase → Integrations → Data API → Exposed schemas → incluir "marketing" (o usuário faz).
--  - Quem LÊ: quem tem a tela liberada (pode_ver_tela). Admin vê tudo.
--  - Quem GRAVA: só a função "marketing-locutor" (service_role), que confere a permissão antes.
--    Assim a chave da voz (ElevenLabs) e a da IA nunca passam pelo navegador.
-- =====================================================================

create schema if not exists marketing;
grant usage on schema marketing to authenticated, service_role;

-- Vozes que podem ser usadas nas locuções (prontas da ElevenLabs ou modeladas a partir de um áudio)
create table if not exists marketing.vozes (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null,
  voice_id       text not null unique,                 -- id da voz na ElevenLabs
  origem         text not null check (origem in ('pronta', 'modelada')),
  descricao      text,
  autorizado_por text,                                 -- voz modelada: quem é a pessoa dona da voz (autorizou)
  amostra_path   text,                                 -- voz modelada: áudio original guardado no bucket
  ativo          boolean not null default true,
  criado_por     uuid references auth.users (id) default auth.uid(),
  criado_em      timestamptz not null default now(),
  constraint voz_modelada_autorizada check (origem = 'pronta' or coalesce(trim(autorizado_por), '') <> '')
);

-- Cada locução gerada (o MP3 fica no bucket "marketing-audios")
create table if not exists marketing.locucoes (
  id           uuid primary key default gen_random_uuid(),
  unidade_id   uuid references public.lojas (id),
  tipo         text not null check (tipo in ('promocao', 'comunicado', 'aviso')),
  onde         text not null check (onde in ('loja', 'externa')),
  ritmo        text not null check (ritmo in ('calmo', 'normal', 'acelerado')),
  titulo       text not null,
  texto_colado text,                                   -- o que a pessoa colou (antes de arrumar)
  roteiro      text not null,                          -- o texto que foi falado
  voz_id       uuid references marketing.vozes (id),
  audio_path   text not null,
  caracteres   int not null default 0,
  criado_por   uuid references auth.users (id) default auth.uid(),
  criado_em    timestamptz not null default now()
);
create index if not exists locucoes_criado_em_idx on marketing.locucoes (criado_em desc);

alter table marketing.vozes enable row level security;
alter table marketing.locucoes enable row level security;

drop policy if exists "vozes: le quem usa o locutor" on marketing.vozes;
create policy "vozes: le quem usa o locutor" on marketing.vozes for select to authenticated
  using (public.pode_ver_tela('marketing.locutor') or public.pode_ver_tela('marketing.vozes'));

drop policy if exists "locucoes: le quem usa o locutor" on marketing.locucoes;
create policy "locucoes: le quem usa o locutor" on marketing.locucoes for select to authenticated
  using (public.pode_ver_tela('marketing.locutor'));

grant select on marketing.vozes, marketing.locucoes to authenticated;
grant all on marketing.vozes, marketing.locucoes to service_role;

-- Bucket PRIVADO dos áudios: locucoes/<ano-mes>/<id>.mp3 e amostras/<id>.<ext>
insert into storage.buckets (id, name, public, file_size_limit)
values ('marketing-audios', 'marketing-audios', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "marketing audios: le quem usa o locutor" on storage.objects;
create policy "marketing audios: le quem usa o locutor" on storage.objects for select to authenticated
  using (bucket_id = 'marketing-audios' and (
    (split_part(name, '/', 1) = 'locucoes' and public.pode_ver_tela('marketing.locutor'))
    or (split_part(name, '/', 1) = 'amostras' and public.pode_ver_tela('marketing.vozes'))
  ));
-- Envio, troca e exclusão de arquivos: só a função (service_role), sem política para o navegador.

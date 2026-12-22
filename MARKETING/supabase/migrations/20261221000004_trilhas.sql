-- =====================================================================
-- MARKETING – MÚSICA DE FUNDO (trilhas) no Locutor, 21/12/2026
-- Pedido do Thiago. A mistura voz + música é feita no navegador (sem custo); o MP3 final
-- é guardado pela função "marketing-locutor" (ação salvar_mix).
--  - Trilhas: quem tem a tela marketing.vozes envia e remove; quem usa o Locutor ouve e escolhe.
--  - Só música livre para uso comercial (ex.: Pixabay Music) – a tela pede confirmação.
-- Aplicar (pasta MARKETING) com:
--   npx -y supabase@3.0.0 db query --remote=blqgmueqsqqpflorusrm --yes -f "supabase/migrations/20261221000004_trilhas.sql"
-- =====================================================================

create table if not exists marketing.trilhas (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null,
  audio_path  text not null,
  origem      text,                                   -- de onde veio (ex.: Pixabay Music) – registro da licença
  ativo       boolean not null default true,
  criado_por  uuid references auth.users (id) default auth.uid(),
  criado_em   timestamptz not null default now()
);
alter table marketing.trilhas enable row level security;

drop policy if exists "trilhas: le quem usa o locutor" on marketing.trilhas;
create policy "trilhas: le quem usa o locutor" on marketing.trilhas for select to authenticated
  using (public.pode_ver_tela('marketing.locutor') or public.pode_ver_tela('marketing.vozes'));

drop policy if exists "trilhas: cadastra quem cuida das vozes" on marketing.trilhas;
create policy "trilhas: cadastra quem cuida das vozes" on marketing.trilhas for insert to authenticated
  with check (public.pode_ver_tela('marketing.vozes') and audio_path like 'trilhas/%');

drop policy if exists "trilhas: altera quem cuida das vozes" on marketing.trilhas;
create policy "trilhas: altera quem cuida das vozes" on marketing.trilhas for update to authenticated
  using (public.pode_ver_tela('marketing.vozes'))
  with check (public.pode_ver_tela('marketing.vozes') and audio_path like 'trilhas/%');

grant select, insert, update on marketing.trilhas to authenticated;
grant all on marketing.trilhas to service_role;

-- Locução: qual trilha e volume; o áudio só da voz fica guardado à parte
alter table marketing.locucoes add column if not exists trilha_id uuid references marketing.trilhas (id);
alter table marketing.locucoes add column if not exists trilha_volume text check (trilha_volume in ('baixo', 'medio', 'alto'));
alter table marketing.locucoes add column if not exists voz_path text;

-- Arquivos das trilhas: trilhas/<id>.mp3 (ler: quem usa o Locutor; enviar: quem cuida das vozes)
drop policy if exists "marketing audios: le quem usa o locutor" on storage.objects;
create policy "marketing audios: le quem usa o locutor" on storage.objects for select to authenticated
  using (bucket_id = 'marketing-audios' and (
    (split_part(name, '/', 1) = 'locucoes' and public.pode_ver_tela('marketing.locutor'))
    or (split_part(name, '/', 1) = 'amostras' and public.pode_ver_tela('marketing.vozes'))
    or (split_part(name, '/', 1) = 'trilhas' and (public.pode_ver_tela('marketing.locutor') or public.pode_ver_tela('marketing.vozes')))
  ));

drop policy if exists "marketing audios: envia trilha" on storage.objects;
create policy "marketing audios: envia trilha" on storage.objects for insert to authenticated
  with check (bucket_id = 'marketing-audios' and split_part(name, '/', 1) = 'trilhas'
              and public.pode_ver_tela('marketing.vozes'));

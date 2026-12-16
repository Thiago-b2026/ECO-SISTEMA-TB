-- Lotes pela PERMISSÃO: quem tem a tela Lotes marcada (e a área Lotes com "ver") usa Lotes, mesmo sendo vendedor.
-- Antes pode_lotes() olhava só o perfil: a aba aparecia e abria vazia. Inserir/editar/excluir seguem a área Lotes (políticas "perm:").
-- Lançar no estoque continua com pode_estoque() (admin, gerente, estoquista).
create or replace function public.pode_lotes()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_any_role(auth.uid(), array['admin','gerente','estoquista']::public.app_role[])
      or (auth.uid() is not null and public.pode_ver_tela('pdv.lotes') and public.permite('lotes', 'ver'));
$$;

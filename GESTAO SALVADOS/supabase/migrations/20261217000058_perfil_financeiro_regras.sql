-- Perfil "Financeiro" (17/12/2026): faz o FINANCEIRO como o gerente (lançar, pagar/receber, estornar, contas bancárias,
-- plano de contas, formas de pagamento, fluxo de caixa, saldos e DRE), mas NÃO tem os poderes de gerente em caixa,
-- vendas, estoque, lotes e transferências (essas regras continuam com is_gestor()/pode_estoque()).
-- As telas continuam valendo (pode_ver_tela) e as áreas também (permite).
create or replace function public.pode_financeiro()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.has_any_role(auth.uid(), array['admin','gerente','financeiro']::public.app_role[]);
$$;
revoke all on function public.pode_financeiro() from public, anon;
grant execute on function public.pode_financeiro() to authenticated;

-- Funções do financeiro: troca is_gestor() por pode_financeiro() a partir da versão QUE ESTÁ NO BANCO (não de arquivo antigo).
do $$
declare f text; def text;
begin
  foreach f in array array['baixar_lancamento','estornar_lancamento','dre_despesas_ano','dre_faturamento_ano','fluxo_caixa','saldos_contas'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = f and p.pronamespace = 'public'::regnamespace;
    if def is null then raise exception 'Função % não existe', f; end if;
    if def !~ 'is_gestor\(\)' then raise exception 'Função % não usa is_gestor()', f; end if;
    execute regexp_replace(def, '(public\.)?is_gestor\(\)', 'public.pode_financeiro()', 'g');
  end loop;
end $$;

-- Políticas das tabelas do financeiro (e de fornecedores em Pessoas): onde era is_gestor(), passa a pode_financeiro().
do $$
declare r record; q text; c text; cmd text;
begin
  for r in select * from pg_policies
            where schemaname = 'public'
              and tablename in ('lancamentos','contas_bancarias','plano_contas','dre_categorias','dre_faturamento','dre_benchmark_loja',
                                'formas_pagamento','meios_pagamento','pessoas')
              and coalesce(qual, '') || coalesce(with_check, '') ~ 'is_gestor\(\)' loop
    q := regexp_replace(r.qual, 'is_gestor\(\)', 'pode_financeiro()', 'g');
    c := regexp_replace(r.with_check, 'is_gestor\(\)', 'pode_financeiro()', 'g');
    cmd := format('alter policy %I on public.%I', r.policyname, r.tablename);
    if q is not null then cmd := cmd || format(' using (%s)', q); end if;
    if c is not null then cmd := cmd || format(' with check (%s)', c); end if;
    execute cmd;
  end loop;
end $$;

-- Pessoas: ler (fornecedores e clientes) também para o financeiro
alter policy "pessoas: ler" on public.pessoas
  using (public.has_any_role(auth.uid(), array['admin','gerente','vendedor','estoquista','financeiro']::public.app_role[]));

-- Eva Regina (usuária do financeiro criada em 17/12 como gerente) passa para o perfil Financeiro
update public.user_roles set role = 'financeiro'
 where role = 'gerente' and user_id = (select id from public.profiles where nome = 'EVA REGINA');

-- Cadastro único – Fase 3: variações e campos por categoria.
--  * categoria_campos: o que cada categoria pede (ex.: Calçados/Roupas → Tamanho/Número e Cor; Eletro → Voltagem). Só o admin altera.
--  * catalogo.atributos (jsonb) e catalogo.grupo_id: cada variação é um produto próprio (SKU, código, etiqueta e estoque),
--    agrupado sob o mesmo "produto pai" (produto_grupos). O nome sai "Tênis Puma Smash 40 Preto".
--  * Os campos obrigatórios valem para cadastro avulso novo e para quem editar o produto. Lote, planilha e o que já existe ficam como estão.

create table if not exists public.categoria_campos (
  categoria text primary key,
  campos jsonb not null default '[]'::jsonb,   -- [{"nome":"Cor","opcoes":["Preto",...],"obrigatorio":true}]
  ativo boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.categoria_campos enable row level security;
drop policy if exists categoria_campos_ler on public.categoria_campos;
create policy categoria_campos_ler on public.categoria_campos for select to authenticated using (true);
drop policy if exists categoria_campos_admin on public.categoria_campos;
create policy categoria_campos_admin on public.categoria_campos for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.categoria_campos to authenticated;

insert into public.categoria_campos (categoria, campos) values
 ('Calçados, Roupas e Bolsas', '[{"nome":"Tamanho/Número","obrigatorio":true,"opcoes":["PP","P","M","G","GG","XG","Único","33","34","35","36","37","38","39","40","41","42","43","44"]},{"nome":"Cor","obrigatorio":true,"opcoes":["Preto","Branco","Cinza","Azul","Vermelho","Rosa","Verde","Amarelo","Bege","Marrom","Colorido"]}]'),
 ('Eletrodomésticos', '[{"nome":"Voltagem","obrigatorio":true,"opcoes":["127V","220V","Bivolt"]}]'),
 ('Eletrônicos, Áudio e Vídeo', '[{"nome":"Voltagem","obrigatorio":true,"opcoes":["127V","220V","Bivolt","Bateria/USB"]}]'),
 ('Ferramentas', '[{"nome":"Voltagem","obrigatorio":true,"opcoes":["127V","220V","Bivolt","Bateria","Manual"]}]'),
 ('Celulares e Telefones', '[{"nome":"Memória","obrigatorio":true,"opcoes":["32GB","64GB","128GB","256GB","512GB"]},{"nome":"Cor","obrigatorio":true,"opcoes":["Preto","Branco","Azul","Verde","Roxo","Dourado","Prata"]}]')
on conflict (categoria) do nothing;

create table if not exists public.produto_grupos (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  categoria text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
alter table public.produto_grupos enable row level security;
drop policy if exists produto_grupos_ler on public.produto_grupos;
create policy produto_grupos_ler on public.produto_grupos for select to authenticated using (true);
grant select on public.produto_grupos to authenticated;

alter table public.catalogo add column if not exists atributos jsonb not null default '{}'::jsonb;
alter table public.catalogo add column if not exists grupo_id uuid references public.produto_grupos(id) on delete set null;
create index if not exists catalogo_grupo_idx on public.catalogo (grupo_id) where grupo_id is not null;

-- campos da categoria (compara sem acento/maiúscula; "roupas" acha "Calçados, Roupas e Bolsas")
create or replace function public.campos_da_categoria(_categoria text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select c.campos from public.categoria_campos c
     where c.ativo and coalesce(trim(_categoria), '') <> ''
       and (public.normalizar_nome(c.categoria) = public.normalizar_nome(_categoria)
            or position(public.normalizar_nome(_categoria) in public.normalizar_nome(c.categoria)) > 0)
     order by public.normalizar_nome(c.categoria) = public.normalizar_nome(_categoria) desc limit 1), '[]'::jsonb);
$$;

create or replace function public.campos_faltando(_categoria text, _atributos jsonb)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(c->>'nome'), '{}')
    from jsonb_array_elements(public.campos_da_categoria(_categoria)) c
   where coalesce((c->>'obrigatorio')::boolean, false)
     and coalesce(trim(coalesce(_atributos, '{}'::jsonb)->>(c->>'nome')), '') = '';
$$;

-- nome com a variação: "Tênis Puma Smash" + {Tamanho/Número: 40, Cor: Preto} → "Tênis Puma Smash 40 Preto"
create or replace function public.nome_com_variacao(_nome text, _categoria text, _atributos jsonb)
returns text language sql stable security definer set search_path = public as $$
  select trim(trim(_nome) || ' ' || coalesce((
    select string_agg(trim(_atributos->>(c->>'nome')), ' ' order by o)
      from jsonb_array_elements(public.campos_da_categoria(_categoria)) with ordinality as e(c, o)
     where coalesce(trim(_atributos->>(c->>'nome')), '') <> ''
       and position(public.normalizar_nome(_atributos->>(c->>'nome')) in public.normalizar_nome(_nome)) = 0), ''));
$$;

-- cadastro avulso com uma ou várias variações (tudo ou nada)
create or replace function public.criar_produto_variacoes(
  _loja_id uuid, _nome text, _categoria text, _preco numeric, _variacoes jsonb,
  _custo numeric default null, _grade text default 'A', _marca text default null, _foto_url text default null,
  _ml_link text default null, _preco_de numeric default null, _motivo_parecido text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _v jsonb; _falta text[]; _grupo uuid; _pid uuid; _titulo text; _skus text[] := '{}'; _n int;
begin
  if not (public.pode_cadastrar_produto() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'; end if;
  if coalesce(trim(_categoria), '') = '' then raise exception 'Escolha a categoria do produto.'; end if;
  _n := jsonb_array_length(coalesce(_variacoes, '[]'::jsonb));
  if _n = 0 then raise exception 'Informe pelo menos uma variação.'; end if;
  if _n > 50 then raise exception 'No máximo 50 variações por vez.'; end if;
  for _v in select * from jsonb_array_elements(_variacoes) loop
    _falta := public.campos_faltando(_categoria, _v->'atributos');
    if cardinality(_falta) > 0 then raise exception 'Preencha % de todas as variações.', array_to_string(_falta, ', '); end if;
  end loop;
  if _n > 1 then
    insert into public.produto_grupos (nome, categoria) values (trim(_nome), _categoria) returning id into _grupo;
  end if;
  for _v in select * from jsonb_array_elements(_variacoes) loop
    _titulo := public.nome_com_variacao(_nome, _categoria, _v->'atributos');
    _pid := public.criar_produto(_loja_id, _titulo, _preco, coalesce((_v->>'quantidade')::numeric, 0), _v->>'codigo_barras', _categoria,
                                 _custo, _grade, 'avulso', _marca, _foto_url, _ml_link, _preco_de, _motivo_parecido);
    update public.catalogo set atributos = coalesce(_v->'atributos', '{}'::jsonb), grupo_id = coalesce(_grupo, grupo_id)
     where id = (select catalogo_id from public.produtos where id = _pid);
    _skus := _skus || (select sku from public.produtos where id = _pid);
  end loop;
  return jsonb_build_object('quantidade', _n, 'skus', to_jsonb(_skus), 'grupo_id', _grupo);
end $$;

-- editar: categoria e campos (vale para todos os locais do mesmo cadastro)
create or replace function public.definir_atributos(_produto uuid, _categoria text, _atributos jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare _p public.produtos; _falta text[];
begin
  select * into _p from public.produtos where id = _produto;
  if _p.id is null or not (public.pode_cadastrar_produto() and public.pode_ver_loja(_p.loja_id)) then raise exception 'Sem permissão'; end if;
  _falta := public.campos_faltando(_categoria, _atributos);
  if cardinality(_falta) > 0 then raise exception 'Preencha: %.', array_to_string(_falta, ', '); end if;
  if coalesce(_p.categoria, '') is distinct from coalesce(nullif(trim(_categoria), ''), '') then
    update public.produtos set categoria = nullif(trim(_categoria), '') where id = _produto;
  end if;
  update public.catalogo set atributos = coalesce(_atributos, '{}'::jsonb) where id = _p.catalogo_id;
end $$;

revoke all on function public.criar_produto_variacoes(uuid, text, text, numeric, jsonb, numeric, text, text, text, text, numeric, text),
  public.definir_atributos(uuid, text, jsonb) from public, anon;
grant execute on function public.criar_produto_variacoes(uuid, text, text, numeric, jsonb, numeric, text, text, text, text, numeric, text),
  public.definir_atributos(uuid, text, jsonb), public.campos_da_categoria(text), public.campos_faltando(text, jsonb),
  public.nome_com_variacao(text, text, jsonb) to authenticated;

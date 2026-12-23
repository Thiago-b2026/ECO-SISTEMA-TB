-- Nome colado da página do Mercado Livre vinha com nota, opiniões, "MAIS VENDIDO", preço e o nome repetido.
-- Limpa na gravação (produto e item de lote) e corrige os que já existem. MESMA regra de src/lib/limpar-nome.ts.
create or replace function public.limpar_nome_produto(_nome text)
returns text language plpgsql immutable set search_path = public as $$
declare t text; r text; i int; m text[];
begin
  if _nome is null then return null; end if;
  t := btrim(regexp_replace(_nome, '\s+', ' ', 'g'));
  i := regexp_instr(t, '\s*(?:\d[.,]\d\s+)?(?:Avaliação\s+\d[.,]\d\s+de\s+5|MAIS VENDIDO(?:\s+\d+º|\s*$)|Adicionar aos favoritos|OFERTA IMPERDÍVEL|R\$\s*\d|Acesse a Loja Oficial|Conferir mais produtos da marca|Novo\s*\|\s*\+?\d|\|\s*Frete Grátis\s*$)');
  r := case when i > 5 then left(t, i - 1) else t end;
  m := regexp_match(r, '^(.{25,}?)\s*\1');
  if m is not null then r := m[1]; end if;
  r := btrim(regexp_replace(r, '[\s|]+$', ''));
  return coalesce(nullif(r, ''), t);
end $$;

create or replace function public.limpa_titulo_trg()
returns trigger language plpgsql set search_path = public as $$
begin
  new.titulo := public.limpar_nome_produto(new.titulo);
  return new;
end $$;
-- "trg_a_" roda antes dos outros gatilhos (o que liga ao cadastro único compara o nome já limpo)
drop trigger if exists trg_a_limpa_titulo on public.produtos;
create trigger trg_a_limpa_titulo before insert or update of titulo on public.produtos for each row execute function public.limpa_titulo_trg();
drop trigger if exists trg_a_limpa_titulo on public.lote_itens;
create trigger trg_a_limpa_titulo before insert or update of titulo on public.lote_itens for each row execute function public.limpa_titulo_trg();

-- corrige os que já existem (só o nome; estoque, preço, SKU e histórico não mudam)
update public.produtos set titulo = public.limpar_nome_produto(titulo) where titulo is distinct from public.limpar_nome_produto(titulo);
update public.lote_itens set titulo = public.limpar_nome_produto(titulo) where titulo is distinct from public.limpar_nome_produto(titulo);

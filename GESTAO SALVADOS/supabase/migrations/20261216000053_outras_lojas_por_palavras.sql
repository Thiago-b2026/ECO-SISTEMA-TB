-- PDV → produto em outra loja: acha pelas PALAVRAS do nome, em qualquer ordem e sem acento
-- (antes exigia a frase igual: "mondial liquidificador" não achava "Liquidificador Mondial"). Resto igual à 0046.
create or replace function public.estoque_outras_lojas(_loja_id uuid, _termo text)
returns table (loja_id uuid, loja_nome text, produto_id uuid, titulo text, codigo_barras text, estoque numeric, preco_venda numeric)
language sql stable security definer set search_path = public as $$
  with t as (
    select trim(public.normalizar_nome(coalesce(_termo, ''))) as termo, regexp_replace(coalesce(_termo, ''), '\D', '', 'g') as digitos
  )
  select p.loja_id, l.nome, p.id, p.titulo, p.codigo_barras, p.estoque_atual, p.preco_venda
    from public.produtos p
    join public.lojas l on l.id = p.loja_id and l.ativo
    cross join t
   where public.pode_ver_loja(_loja_id)
     and p.loja_id <> _loja_id
     and p.ativo and p.estoque_atual > 0
     and length(t.termo) >= 2
     and (not exists (select 1 from regexp_split_to_table(t.termo, '\s+') w where position(w in public.normalizar_nome(p.titulo)) = 0)
          or (length(t.digitos) >= 8 and p.codigo_barras = t.digitos))
   order by l.nome, p.titulo
   limit 10;
$$;

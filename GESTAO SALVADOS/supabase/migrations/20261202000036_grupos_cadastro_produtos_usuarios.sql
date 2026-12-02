-- Separa "Cadastros" em dois grupos com nomes claros (menu e editor de permissões do PDV e do Portal):
--  - pdv.produtos  → "Cadastro de produtos"  (Produtos: cadastro, mercadológico, lotes, etiquetas, transferências, Mercado Livre)
--  - pdv.cadastros → "Cadastro de usuários"  (Pessoas e login de acesso, Empresas)
-- Só muda o NOME e a ORDEM dos grupos: as telas, os acessos de cada pessoa e os códigos continuam iguais.
insert into public.grupos (sistema, codigo, nome, ordem) values
  ('pdv', 'produtos',   'Cadastro de produtos', 30),
  ('pdv', 'cadastros',  'Cadastro de usuários', 35)
on conflict (sistema, codigo) do update set nome = excluded.nome, ordem = excluded.ordem;

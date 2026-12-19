-- Importação de lote por planilha (modelo do PrecificaLote: com link e código):
--  - lotes.ordem_busca: o robô começa pelo NOME (padrão, como sempre foi) ou pelo LINK da planilha;
--  - lote_itens.link_planilha / codigo_planilha: guardam o que veio na planilha (o robô limpa o ml_link quando não acha).
alter table public.lotes add column if not exists ordem_busca text not null default 'nome';
alter table public.lotes drop constraint if exists lotes_ordem_busca_check;
alter table public.lotes add constraint lotes_ordem_busca_check check (ordem_busca in ('nome', 'link'));
alter table public.lote_itens add column if not exists link_planilha text;
alter table public.lote_itens add column if not exists codigo_planilha text;

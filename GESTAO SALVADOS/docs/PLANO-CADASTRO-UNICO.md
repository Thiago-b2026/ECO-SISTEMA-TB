# Plano: Cadastro único + Depósito (decidido em 20/12/2026)

Motivo: cadastros repetidos (cada loja tinha o seu cadastro). Levantamento em 20/12: 3.015 cadastros
(Monte Sinai 2.059, Eldorado 956); só 8 produtos existem nas duas lojas.

## Decisões do usuário (todas "A")
1. **Cadastro único**: um SKU por produto para todas as lojas; estoque separado por local (Depósito, Loja 01, Loja 02).
   Loja sem estoque **pede transferência**.
2. Cadastros atuais: **unificar com conferência** (iguais juntam sozinhos; parecidos vão para lista de decisão).
3. **Produto com variações** (pai + variações com número/cor/voltagem, cada uma com código e estoque); cadastro pergunta os campos da categoria.
4. **Lotes e cadastros novos entram no Depósito**; depois "Enviar para a loja". Estoque que já está nas lojas fica onde está.
5. **Preço único** no cadastro (loja só tem preço diferente se marcado de propósito).
6. **Permissão nova** "Enviar do Depósito para as lojas" (aprova pedidos); pedir transferência continua liberado ao vendedor.

## Desenho técnico (para não quebrar PDV/vendas/histórico)
- Tabela nova `catalogo` (cadastro único: título, EAN, foto, ml_link, categoria, NCM, preço, pai/variação + atributos jsonb).
- `produtos` continua como a **ficha da loja** (estoque, PDV, histórico, 36 funções e 16 telas seguem funcionando), ganha `catalogo_id`
  com único (catalogo_id, loja_id) → banco proíbe repetido na loja.
- Loja nova "Depósito Salvados" (tipo depósito, fora do PDV). FKs que apontam para produtos: stock_movements, venda_itens,
  transferencia_itens, pedidos_estoque, crm_pedidos, etiquetas_impressas, lote_itens, produtos_nao_repetidos.

## Fases (cada uma ensaiada, com prévia e "Pode publicar")
1. Catálogo único + Depósito + migração dos 3.015 cadastros.
2. Enviar para a loja / pedido de transferência pelo PDV (reaproveita `pedidos_estoque`, `enviar_transferencia`).
3. Cadastro inteligente com variações e campos por categoria.

// Nome de produto colado da página do Mercado Livre: tira o que é da página e não do produto
// (nota e opiniões, "MAIS VENDIDO", preço, "Adicionar aos favoritos"…) e o nome repetido em sequência.
// MESMA regra do banco (limpar_nome_produto, migration 0074). Só corta texto da página; palavra do anúncio
// como "Promoção" ou "Compressão" fica.
const CORTE = /\s*(?:\d[.,]\d\s+)?(?:Avaliação\s+\d[.,]\d\s+de\s+5|MAIS VENDIDO(?:\s+\d+º|\s*$)|Adicionar aos favoritos|OFERTA IMPERDÍVEL|R\$\s*\d|Acesse a Loja Oficial|Conferir mais produtos da marca|Novo\s*\|\s*\+?\d|\|\s*Frete Grátis\s*$)/;
const REPETIDO = /^(.{25,}?)\s*\1/;

export function limparNomeProduto(nome: string | null | undefined): string {
  const t = (nome ?? "").replace(/\s+/g, " ").trim();
  const i = t.search(CORTE);
  let r = i >= 5 ? t.slice(0, i) : t;
  const rep = REPETIDO.exec(r);
  if (rep) r = rep[1];
  return r.replace(/[\s|]+$/, "").trim() || t;
}

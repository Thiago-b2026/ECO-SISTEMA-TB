// Contas dos relatórios que vieram do painel antigo: média por dia, vendas por horário e ranking de desconto.

export interface DescontoVendedor {
  vendedor: string;
  vendas: number;
  vendas_com_desconto: number;
  /** valor cheio (preço × quantidade) */
  bruto: number;
  /** valor vendido (já com desconto) */
  valor: number;
  desconto: number;
  /** desconto ÷ valor cheio × 100 */
  pct: number;
}

export interface RelExtra {
  itens: number;
  bruto: number;
  desconto: number;
  cancelado_valor: number;
  cancelado_vendas: number;
  por_hora: { hora: number; valor: number; vendas: number }[];
  desconto_por_vendedor: DescontoVendedor[];
  parcelado_valor?: number;
  parcelado_vendas?: number;
  /** forma = dinheiro | pix | debito | credito (à vista) | credito_parcelado | outro */
  pagamento_por_vendedor?: { vendedor: string; forma: string; vendas: number; valor: number }[];
}

/** Ordem e nome das colunas de "Formas de pagamento por vendedor". */
export const COLUNAS_PAGAMENTO = [
  { forma: "dinheiro", nome: "Dinheiro" }, { forma: "pix", nome: "Pix" }, { forma: "debito", nome: "Débito" },
  { forma: "credito", nome: "Crédito à vista" }, { forma: "credito_parcelado", nome: "Crédito parcelado" }, { forma: "outro", nome: "Outro" },
] as const;

/** Uma linha por vendedor com o valor de cada forma e o total; maior total primeiro. Colunas sem nenhum valor saem. */
export function tabelaPagamentoVendedor(lista: NonNullable<RelExtra["pagamento_por_vendedor"]>) {
  const m = new Map<string, Record<string, number>>();
  for (const x of lista) {
    const l = m.get(x.vendedor) ?? {};
    l[x.forma] = (l[x.forma] ?? 0) + Number(x.valor);
    m.set(x.vendedor, l);
  }
  const colunas = COLUNAS_PAGAMENTO.filter((c) => lista.some((x) => x.forma === c.forma && Number(x.valor) !== 0));
  const linhas = [...m].map(([vendedor, v]) => ({ vendedor, valores: v, total: Object.values(v).reduce((s, n) => s + n, 0) }))
    .sort((a, b) => b.total - a.total || a.vendedor.localeCompare(b.vendedor));
  return { colunas, linhas };
}

/** Dias corridos do período (de..até), sem contar dias no futuro. Mínimo 1. */
export function diasNoPeriodo(de: string, ate: string, hoje: string): number {
  const fim = ate > hoje ? hoje : ate;
  const ms = Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

/** Meses do calendário no período (de..até, sem passar de hoje); o mês em andamento conta como 1. Mínimo 1. */
export function mesesNoPeriodo(de: string, ate: string, hoje: string): number {
  const fim = ate > hoje ? hoje : ate;
  const m = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
  return Math.max(1, m(fim) - m(de) + 1);
}

/** Ranking de desconto: por valor (R$) ou por % sobre o valor cheio. Empate: maior valor vendido primeiro. */
export function ordenarRanking(lista: DescontoVendedor[], por: "valor" | "pct"): DescontoVendedor[] {
  const k = (x: DescontoVendedor) => Number(por === "valor" ? x.desconto : x.pct);
  return [...lista].sort((a, b) => k(b) - k(a) || Number(b.valor) - Number(a.valor) || a.vendedor.localeCompare(b.vendedor));
}

/** As 24 horas (0h a 23h), preenchendo com zero as horas sem venda. */
export function horasCompletas(porHora: RelExtra["por_hora"]): { hora: number; valor: number; vendas: number }[] {
  return Array.from({ length: 24 }, (_, h) => {
    const x = porHora.find((p) => Number(p.hora) === h);
    return { hora: h, valor: Number(x?.valor ?? 0), vendas: Number(x?.vendas ?? 0) };
  });
}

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
}

/** Dias corridos do período (de..até), sem contar dias no futuro. Mínimo 1. */
export function diasNoPeriodo(de: string, ate: string, hoje: string): number {
  const fim = ate > hoje ? hoje : ate;
  const ms = Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86400000) + 1);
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

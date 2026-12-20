// Histórico de estoque de um produto: coloca o saldo depois de cada movimentação e filtra.
export interface Movimento {
  id: string;
  tipo: string;
  quantidade: number;
  motivo: string | null;
  created_at: string;
  user_id: string | null;
}
export interface MovimentoComSaldo extends Movimento { saldo: number }

export const FILTROS_MOV = [
  { id: "todos", nome: "Todas" },
  { id: "entradas", nome: "Entradas" },
  { id: "vendas", nome: "Vendas" },
  { id: "balanco", nome: "Balanço" },
  { id: "transf", nome: "Transferências" },
  { id: "perda", nome: "Perdas" },
] as const;
export type FiltroMov = (typeof FILTROS_MOV)[number]["id"];

const TIPOS: Record<Exclude<FiltroMov, "todos">, string[]> = {
  entradas: ["entrada", "devolucao"],
  vendas: ["venda", "cancelamento_venda"],
  balanco: ["ajuste"],
  transf: ["transferencia_saida", "transferencia_entrada"],
  perda: ["perda"],
};

const arred = (n: number) => Math.round(n * 1000) / 1000;

/** Recebe da mais NOVA para a mais antiga; o saldo da primeira é o estoque de agora. */
export function comSaldo(movs: Movimento[], estoqueAtual: number): MovimentoComSaldo[] {
  let saldo = Number(estoqueAtual);
  return movs.map((m) => {
    const linha = { ...m, quantidade: Number(m.quantidade), saldo: arred(saldo) };
    saldo -= Number(m.quantidade);
    return linha;
  });
}

export const filtrarMov = <T extends Movimento>(movs: T[], f: FiltroMov) => (f === "todos" ? movs : movs.filter((m) => TIPOS[f].includes(m.tipo)));

export const totaisMov = (movs: Movimento[]) => ({
  entrou: arred(movs.reduce((s, m) => s + Math.max(0, Number(m.quantidade)), 0)),
  saiu: arred(movs.reduce((s, m) => s + Math.max(0, -Number(m.quantidade)), 0)),
});

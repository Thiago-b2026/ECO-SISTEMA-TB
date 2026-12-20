import { describe, expect, it } from "vitest";
import { comSaldo, filtrarMov, totaisMov, type Movimento } from "@/lib/historico-estoque";

const m = (id: string, tipo: string, quantidade: number): Movimento => ({ id, tipo, quantidade, motivo: null, created_at: "2026-12-20T10:00:00Z", user_id: null });

describe("histórico de estoque", () => {
  // da mais nova para a mais antiga: entrou 10, vendeu 3, balanço -2 → 5
  const movs = [m("c", "ajuste", -2), m("b", "venda", -3), m("a", "entrada", 10)];
  it("mostra o estoque depois de cada movimentação", () => {
    expect(comSaldo(movs, 5).map((x) => x.saldo)).toEqual([5, 7, 10]);
  });
  it("filtra sem mudar o saldo e soma o que entrou e saiu", () => {
    expect(filtrarMov(comSaldo(movs, 5), "vendas").map((x) => x.saldo)).toEqual([7]);
    expect(filtrarMov(movs, "todos")).toHaveLength(3);
    expect(totaisMov(movs)).toEqual({ entrou: 10, saiu: 5 });
  });
  it("não deixa sobra de conta com quantidade quebrada", () => {
    expect(comSaldo([m("b", "venda", -0.1), m("a", "entrada", 0.3)], 0.2)[1].saldo).toBe(0.3);
  });
});

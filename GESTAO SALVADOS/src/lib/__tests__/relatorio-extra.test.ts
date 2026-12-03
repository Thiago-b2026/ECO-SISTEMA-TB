import { describe, expect, it } from "vitest";
import { diasNoPeriodo, horasCompletas, ordenarRanking, type DescontoVendedor } from "@/lib/relatorio-extra";

const v = (vendedor: string, desconto: number, pct: number, valor = 100): DescontoVendedor =>
  ({ vendedor, vendas: 1, vendas_com_desconto: 1, bruto: valor + desconto, valor, desconto, pct });

describe("relatórios: média por dia, horário e ranking de desconto", () => {
  it("conta os dias corridos do período sem passar de hoje", () => {
    expect(diasNoPeriodo("2026-07-01", "2026-07-31", "2026-12-02")).toBe(31);
    expect(diasNoPeriodo("2026-12-01", "2026-12-31", "2026-12-02")).toBe(2);
    expect(diasNoPeriodo("2026-12-02", "2026-12-02", "2026-12-02")).toBe(1);
  });

  it("ordena o ranking de desconto por valor ou por porcentagem", () => {
    const lista = [v("ANA", 50, 5), v("BIA", 30, 15), v("CAU", 80, 2)];
    expect(ordenarRanking(lista, "valor").map((x) => x.vendedor)).toEqual(["CAU", "ANA", "BIA"]);
    expect(ordenarRanking(lista, "pct").map((x) => x.vendedor)).toEqual(["BIA", "ANA", "CAU"]);
  });

  it("completa as 24 horas com zero", () => {
    const h = horasCompletas([{ hora: 9, valor: 100, vendas: 2 }, { hora: 17, valor: 300, vendas: 4 }]);
    expect(h).toHaveLength(24);
    expect(h[9]).toEqual({ hora: 9, valor: 100, vendas: 2 });
    expect(h[0].valor).toBe(0);
  });
});

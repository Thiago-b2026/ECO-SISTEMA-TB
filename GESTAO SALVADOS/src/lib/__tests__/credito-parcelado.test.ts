import { describe, expect, it } from "vitest";
import { rotuloPagamento } from "@/lib/caixa";
import { tabelaPagamentoVendedor } from "@/lib/relatorio-extra";

describe("crédito parcelado", () => {
  it("rótulo: Crédito 3x só no crédito parcelado", () => {
    expect(rotuloPagamento("credito", 3)).toBe("Crédito 3x");
    expect(rotuloPagamento("credito", 1)).toBe("Crédito");
    expect(rotuloPagamento("credito", null)).toBe("Crédito");
    expect(rotuloPagamento("pix", 5)).toBe("Pix");
  });
  it("formas por vendedor: uma linha por vendedor, maior total primeiro, só colunas com valor", () => {
    const t = tabelaPagamentoVendedor([
      { vendedor: "NAGILA", forma: "pix", vendas: 2, valor: 100 },
      { vendedor: "VIVIANE", forma: "credito_parcelado", vendas: 1, valor: 300 },
      { vendedor: "VIVIANE", forma: "pix", vendas: 1, valor: 50 },
    ]);
    expect(t.colunas.map((c) => c.forma)).toEqual(["pix", "credito_parcelado"]);
    expect(t.linhas.map((l) => [l.vendedor, l.total, l.valores.credito_parcelado ?? 0])).toEqual([["VIVIANE", 350, 300], ["NAGILA", 100, 0]]);
  });
});

import { mesesNoPeriodo } from "@/lib/relatorio-extra";
describe("média por mês", () => {
  it("conta os meses do calendário, sem passar de hoje", () => {
    expect(mesesNoPeriodo("2026-07-01", "2026-12-31", "2026-12-18")).toBe(6);
    expect(mesesNoPeriodo("2026-01-01", "2026-12-18", "2026-12-18")).toBe(12);
    expect(mesesNoPeriodo("2026-12-01", "2026-12-18", "2026-12-18")).toBe(1);
    expect(mesesNoPeriodo("2025-12-01", "2026-02-10", "2026-12-18")).toBe(3);
  });
});

import { periodoAnterior, vendasNoGrafico } from "@/routes/_app.dashboard";
describe("Resumo do Dashboard com período", () => {
  it("compara com o período anterior de mesmo tamanho", () => {
    expect(periodoAnterior("2026-12-18", "2026-12-18")).toEqual({ de: "2026-12-17", ate: "2026-12-17", nome: "o dia anterior" });
    expect(periodoAnterior("2026-12-01", "2026-12-18")).toEqual({ de: "2026-11-13", ate: "2026-11-30", nome: "os 18 dias anteriores" });
  });
  it("gráfico por dia até 62 dias, por mês acima disso", () => {
    const d = vendasNoGrafico("2026-12-01", "2026-12-03", [{ dia: "2026-12-02", valor: 10, vendas: 1 }]);
    expect([d.porMes, d.dados.map((x) => x.valor)]).toEqual([false, [0, 10, 0]]);
    const m = vendasNoGrafico("2026-07-01", "2026-12-18", [{ dia: "2026-07-05", valor: 5, vendas: 1 }, { dia: "2026-07-09", valor: 5, vendas: 1 }]);
    expect([m.porMes, m.dados.length, m.dados[0].valor, m.dados[0].nome]).toEqual([true, 6, 10, "07/26"]);
  });
});

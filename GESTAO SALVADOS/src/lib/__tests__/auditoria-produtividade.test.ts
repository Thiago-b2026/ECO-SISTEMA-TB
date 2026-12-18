import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
import { duracao, mediaPorCadastro, totalPorUsuario } from "@/routes/_app.auditoria";

const l = (user_id: string, dia: string, x: Partial<Record<string, number>> = {}, primeira = `${dia}T13:00:00Z`, ultima = `${dia}T20:00:00Z`) => ({
  dia, user_id, usuario: user_id, primeira, ultima, acoes: 10, minutos_ativos: 60, produtos: 2, itens_lote: 0, vendas: 1, financeiro: 0, alteracoes: 3, exclusoes: 0, ...x,
});

describe("auditoria e produtividade", () => {
  it("soma o período por usuário, conta os dias e pega a primeira e a última ação", () => {
    const t = totalPorUsuario([l("vivi", "2026-12-16"), l("vivi", "2026-12-17", { acoes: 5 }, "2026-12-17T11:00:00Z"), l("nagila", "2026-12-17", { acoes: 1 })]);
    expect(t.map((x) => [x.user_id, x.acoes, x.dias, x.produtos, x.minutos_ativos])).toEqual([["vivi", 15, 2, 4, 120], ["nagila", 1, 1, 2, 60]]);
    expect(t[0].primeira).toBe("2026-12-16T13:00:00Z");
    expect(t[0].ultima).toBe("2026-12-17T20:00:00Z");
  });
  it("aceita números que vêm como texto do banco", () => {
    expect(totalPorUsuario([l("a", "2026-12-16", { acoes: "3" as unknown as number }), l("a", "2026-12-17", { acoes: "4" as unknown as number })])[0].acoes).toBe(7);
  });
  it("tempo e tempo por cadastro", () => {
    expect(duracao(45)).toBe("45 min");
    expect(duracao(125)).toBe("2h05");
    expect(mediaPorCadastro({ minutos_ativos: 60, produtos: 3, itens_lote: 5 })).toBe(7.5);
    expect(mediaPorCadastro({ minutos_ativos: 60, produtos: 0, itens_lote: 0 })).toBeNull();
  });
});

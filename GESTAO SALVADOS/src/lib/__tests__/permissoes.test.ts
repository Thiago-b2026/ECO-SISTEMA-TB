import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ACOES_ESPECIAIS, ACOES_RESTRITAS, MODELOS, MODULOS } from "@/lib/permissoes";

describe("modelos de permissão", () => {
  it("cobrem todas as áreas e ações, sem inserir/editar/excluir sem ver", () => {
    for (const md of MODELOS) {
      expect(Object.keys(md.modulos).sort()).toEqual(MODULOS.map((m) => m.id).sort());
      expect(Object.keys(md.acoes).sort()).toEqual(ACOES_ESPECIAIS.map((a) => a.id).sort());
      for (const l of Object.values(md.modulos)) if (l.inserir || l.editar || l.excluir) expect(l.ver).toBe(true);
    }
  });
  it("vendedor vende mas não cancela nem dá desconto", () => {
    const v = MODELOS.find((m) => m.id === "vendedor")!;
    expect(v.modulos.vendas.inserir).toBe(true);
    expect(v.modulos.produtos.ver).toBe(true);
    expect(v.acoes["vendas.cancelar"]).toBe(false);
    expect(v.acoes["vendas.desconto"]).toBe(false);
  });
});

describe("ações especiais novas (13/12): aparecem no editor e começam desligadas", () => {
  const novas = ["vendas.autorizar_desconto", "vendas.editar"] as const;
  it("estão no editor de permissões e são restritas (só liga quando o admin marcar)", () => {
    for (const c of novas) {
      expect(ACOES_ESPECIAIS.some((a) => a.id === c), c).toBe(true);
      expect(ACOES_RESTRITAS, c).toContain(c);
      for (const md of MODELOS.filter((m) => m.id !== "admin")) expect(md.acoes[c], `${md.id}: ${c}`).toBe(false);
    }
  });
  it("o banco aceita gravar a permissão (constraint) e confere de novo na função", () => {
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000048_editar_venda.sql"), "utf8");
    for (const c of novas) expect(sql, c).toContain(`'${c}'`);
    expect(sql).toContain("a.chave = 'vendas.editar' and a.permitido");
    const sql45 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000045_autorizacao_desconto.sql"), "utf8");
    expect(sql45).toContain("a.chave = 'vendas.autorizar_desconto' and a.permitido");
    // pedido de alteração de venda: só quem tem "vendas.editar" (ou admin) responde
    const sql49 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000049_pedido_edicao_venda.sql"), "utf8");
    expect(sql49).toMatch(/responder_edicao_venda[\s\S]*pode_editar_venda\(auth\.uid\(\)\)/);
    expect(sql49).toContain("Ninguém autoriza o próprio pedido");
  });
});

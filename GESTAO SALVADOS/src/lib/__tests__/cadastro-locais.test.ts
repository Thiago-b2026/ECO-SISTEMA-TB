import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { passaEstoque, textoOutros } from "@/lib/cadastro-locais";

describe("cadastro em todos os locais", () => {
  it("a busca acha produto zerado mesmo com o filtro 'com estoque'", () => {
    expect(passaEstoque(0, true, "")).toBe(false);
    expect(passaEstoque(0, true, "  ")).toBe(false);
    expect(passaEstoque(0, true, "tênis")).toBe(true);
    expect(passaEstoque(0, false, "")).toBe(true);
    expect(passaEstoque(3, true, "")).toBe(true);
  });
  it("diz onde tem estoque", () => {
    expect(textoOutros([{ loja: "Eldorado", estoque: 5 }, { loja: "Monte Sinai", estoque: 2 }])).toBe("sem estoque aqui · tem em: Eldorado 5, Monte Sinai 2");
    expect(textoOutros([])).toBe("sem estoque em nenhum local");
  });
  it("o banco confere permissão, nunca grava estoque e não conta a ficha na produtividade", () => {
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261223000073_cadastro_todos_locais.sql"), "utf8");
    expect(sql).toContain("if not (public.pode_cadastrar_produto() and public.pode_ver_loja(_loja_id)) then raise exception 'Sem permissão'");
    expect(sql).toContain("public.garantir_ficha(uuid, uuid) from public, anon");
    expect(sql).not.toMatch(/insert into public\.stock_movements/);
    expect(sql).toContain("and not p.ficha_auto");
  });
});

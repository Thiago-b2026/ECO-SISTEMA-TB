import { describe, expect, it } from "vitest";
import { camposDaCategoria, camposFaltando, nomeComVariacao, type CategoriaCampos } from "@/lib/categorias";

const LISTA: CategoriaCampos[] = [
  { categoria: "Calçados, Roupas e Bolsas", ativo: true, campos: [{ nome: "Tamanho/Número", obrigatorio: true }, { nome: "Cor", obrigatorio: true }] },
  { categoria: "Eletrodomésticos", ativo: true, campos: [{ nome: "Voltagem", obrigatorio: true }] },
];

describe("campos por categoria", () => {
  it("acha pela categoria inteira ou pelo nome curto", () => {
    expect(camposDaCategoria(LISTA, "Calçados, Roupas e Bolsas")).toHaveLength(2);
    expect(camposDaCategoria(LISTA, "roupas")).toHaveLength(2);
    expect(camposDaCategoria(LISTA, "eletrodomesticos")[0].nome).toBe("Voltagem");
    expect(camposDaCategoria(LISTA, "Pet Shop")).toEqual([]);
    expect(camposDaCategoria(LISTA, null)).toEqual([]);
  });
  it("aponta o que falta e monta o nome da variação", () => {
    const c = camposDaCategoria(LISTA, "roupas");
    expect(camposFaltando(c, { "Tamanho/Número": "40" })).toEqual(["Cor"]);
    expect(nomeComVariacao("Tênis Puma Smash", c, { "Tamanho/Número": "40", Cor: "Preto" })).toBe("Tênis Puma Smash 40 Preto");
    expect(nomeComVariacao("Tênis Puma Preto", c, { "Tamanho/Número": "40", Cor: "preto" })).toBe("Tênis Puma Preto 40");
  });
  it("a migration cobra os obrigatórios no banco e só o admin muda os campos", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000071_variacoes_campos_categoria.sql"), "utf8");
    expect(sql).toContain("using (public.is_admin()) with check (public.is_admin())");
    expect(sql.match(/campos_faltando\(_categoria, _/g)?.length).toBe(2);
  });
});

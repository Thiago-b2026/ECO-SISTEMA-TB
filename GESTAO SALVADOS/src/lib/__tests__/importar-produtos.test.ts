import { describe, expect, it } from "vitest";
import { COLUNAS_MODELO, lerLinhasProdutos, mapearColunas, montarPrevia } from "@/lib/importar-produtos";

const CAB = COLUNAS_MODELO.map((c) => c.titulo);

describe("importar cadastro de produtos por planilha", () => {
  it("lê o modelo pelos títulos, mesmo com as colunas trocadas de lugar", () => {
    const linhas = [
      ["Preço de venda (R$) *", "Nome do produto *", "Quantidade"],
      [89.9, "Liquidificador Mondial", 3],
    ];
    expect(mapearColunas(linhas).inicio).toBe(1);
    const r = lerLinhasProdutos(linhas);
    expect(r[0]).toMatchObject({ titulo: "Liquidificador Mondial", preco: 89.9, quantidade: 3, grade: "A", erro: null });
  });

  it("valida nome e preço, ignora linha em branco e lê preço com vírgula", () => {
    const r = lerLinhasProdutos([
      CAB,
      ["Ventilador 40cm", "129,90", "", "7891234567890", "b", "60", "Ventilação"],
      [null, null, null, null, null, null, null],
      ["", "10", "1"],
      ["Sem preço", "", "2"],
    ]);
    expect(r).toHaveLength(3);
    expect(r[0]).toMatchObject({ linha: 2, preco: 129.9, quantidade: 0, codigo_barras: "7891234567890", grade: "B", custo: 60, categoria: "Ventilação", erro: null });
    expect(r[1]).toMatchObject({ linha: 4, erro: "sem nome" });
    expect(r[2]).toMatchObject({ linha: 5, erro: "preço vazio ou inválido" });
  });

  it("junta repetidos da planilha e marca o que já existe na loja", () => {
    const linhas = lerLinhasProdutos([
      CAB,
      ["Chaleira Elétrica 1,8L", "79,90", "2"],
      ["CHALEIRA ELETRICA 1,8 L", "79,90", "3"],
      ["Sanduicheira Grill", "59,90", "1", "789000"],
      ["Mixer", "", "1"],
    ]);
    const previa = montarPrevia(linhas, [{ id: "p1", sku: "A100", titulo: "Sanduicheira grill", codigo_barras: null, estoque_atual: 4 }]);
    const chaleira = previa.find((p) => p.titulo.startsWith("Chaleira"))!;
    expect(chaleira).toMatchObject({ situacao: "novo", quantidade: 5, juntadas: 1 });
    expect(previa.find((p) => p.titulo.startsWith("Sanduicheira"))).toMatchObject({ situacao: "existe", existente: { sku: "A100" } });
    expect(previa.find((p) => p.linha === 5)).toMatchObject({ situacao: "erro" });
  });
});

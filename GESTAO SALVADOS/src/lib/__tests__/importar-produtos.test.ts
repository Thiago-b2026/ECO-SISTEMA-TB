import { describe, expect, it } from "vitest";
import { CABECALHO_LOTE, COLUNAS_MODELO, MAPA_PADRAO, duplicadosDaPrevia, lerLinhasProdutos, linhaModeloLote, linhaRelatorio, mapearColunas, montarPrevia, reconhecerPlanilha } from "@/lib/importar-produtos";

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
      ["Nome do produto *", "Preço de venda (R$) *", "Quantidade", "Código de barras", "Grade (A, B, C ou D)", "Custo (R$)", "Categoria"], // modelo antigo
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

  it("lê pelas letras das colunas e pela primeira linha, como na importação do lote", () => {
    const planilha = [
      ["Relatório do fornecedor"],
      ["Qtd", "Descrição", "Valor"],
      [2, "Air Fryer 4L", "199,90"],
    ];
    const r = lerLinhasProdutos(planilha, { colunas: { ...MAPA_PADRAO.colunas, titulo: "B", preco: "c", quantidade: "A", codigo_barras: "", grade: "", custo: "", categoria: "", link: "" }, linhaInicial: 3 });
    expect(r).toEqual([expect.objectContaining({ linha: 3, titulo: "Air Fryer 4L", preco: 199.9, quantidade: 2, grade: "A", erro: null })]);
    // padrão do modelo: D nome, E preço, B quantidade, começa na linha 8
    const vazias = Array.from({ length: 7 }, () => []);
    expect(lerLinhasProdutos([...vazias, [null, "1", "A", "Mixer", "49,90"]], MAPA_PADRAO)[0]).toMatchObject({ linha: 8, titulo: "Mixer", preco: 49.9, quantidade: 1 });
    expect(() => lerLinhasProdutos(planilha, { colunas: { ...MAPA_PADRAO.colunas, preco: "" }, linhaInicial: 2 })).toThrow(/Preço de venda/);
    expect(() => lerLinhasProdutos(planilha, { colunas: { ...MAPA_PADRAO.colunas, titulo: "1" }, linhaInicial: 2 })).toThrow(/não é uma letra/);
  });

  it("relatório de duplicados: do já cadastrado aproveita só a quantidade; repetido na planilha entra uma vez", () => {
    const previa = montarPrevia(lerLinhasProdutos([
      CAB,
      ["Sanduicheira Grill", "99,90", "3"],
      ["Chaleira 1,8L", "79,90", "2"],
      ["CHALEIRA 1,8L", "79,90", "1"],
      ["Ventilador", "129,90", "1"],
    ]), [{ id: "p1", sku: "A100", titulo: "Sanduicheira grill", codigo_barras: null, estoque_atual: 4, preco_venda: 59.9 }]);
    const dup = duplicadosDaPrevia(previa);
    expect(dup.map((d) => d.titulo)).toEqual(["Sanduicheira Grill", "Chaleira 1,8L"]);
    const r = linhaRelatorio(dup[0], true, { status: "somado" });
    expect(r).toMatchObject({ sku: "A100", precoCadastro: 59.9, precoPlanilha: 99.9, estoqueAntes: 4, quantidade: 3, estoqueDepois: 7 });
    expect(r.situacao).toContain("somou 3");
    expect(linhaRelatorio(dup[0], false)).toMatchObject({ quantidade: 0, estoqueDepois: 4 });
    expect(linhaRelatorio(dup[0], true, { status: "erro", motivo: "sem permissão" })).toMatchObject({ estoqueDepois: 4, situacao: "Erro ao somar: sem permissão" });
    expect(linhaRelatorio(dup[1], true).situacao).toContain("Repetido 2x");
  });

  it("reconhece a planilha de lote (PrecificaLote / Baixar-Exportar) e usa a % quando o custo vem zerado", () => {
    const link = "https://www.mercadolivre.com.br/red-dot/up/MLBU2864183501";
    const planilha = [
      [], [null, null, "LOTE OUTUBRO"], ["Qnt. Pallet:", "6"], ["Qnt. Categorias:", "27"], [], [null, 32],
      CABECALHO_LOTE,
      ["MZ-0393", 30, "A", "Red Dot 1x40", 149.99, 4499.7, 0, "Esportes e Fitness", link, "P3149"],
      ["MZ-0393", 2, "B", "Cafeteira Mondial", 94.97, 189.94, 36.93, "Eletrodomésticos", "", "P3150"],
    ];
    expect(linhaModeloLote(planilha)).toBe(8);
    const m = reconhecerPlanilha(planilha)!;
    expect(m).toEqual({ linhaInicial: 8, colunas: { ...MAPA_PADRAO.colunas, codigo_barras: "" } });
    const r = lerLinhasProdutos(planilha, m, 35);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ titulo: "Red Dot 1x40", preco: 149.99, quantidade: 30, custo: 52.5, categoria: "Esportes e Fitness", link, erro: null });
    expect(r[1]).toMatchObject({ grade: "B", custo: 36.93, link: null });
    expect(lerLinhasProdutos(planilha, m)[0].custo).toBeNull();
    expect(linhaModeloLote([["Nome", "Preço"]])).toBeNull();
    expect(reconhecerPlanilha([["x", "y"]])).toBeNull();
  });
});

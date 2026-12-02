// Cadastro de produtos em lote por planilha (tela Produtos → Cadastro).
// O modelo tem as mesmas informações do "Produto avulso": nome, preço, quantidade, código de barras, grade, custo e categoria.
import { lerNumero } from "@/lib/precificacao";
import { acharDuplicado, normalizarNome, unificarLinhas, type Comparavel } from "@/lib/duplicados";
import type { Linha } from "@/lib/planilha";

/** Colunas do modelo, na ordem. `chaves` = jeitos aceitos de escrever o título da coluna. */
export const COLUNAS_MODELO = [
  { campo: "titulo", titulo: "Nome do produto *", largura: 50, chaves: ["nome do produto", "nome", "produto", "descricao", "titulo"] },
  { campo: "preco", titulo: "Preço de venda (R$) *", largura: 18, chaves: ["preco de venda r", "preco de venda", "preco", "valor", "preco venda"] },
  { campo: "quantidade", titulo: "Quantidade", largura: 12, chaves: ["quantidade", "qtd", "qtde", "estoque"] },
  { campo: "codigo_barras", titulo: "Código de barras", largura: 20, chaves: ["codigo de barras", "codigo barras", "ean", "gtin", "cod barras"] },
  { campo: "grade", titulo: "Grade (A, B, C ou D)", largura: 18, chaves: ["grade a b c ou d", "grade", "condicao"] },
  { campo: "custo", titulo: "Custo (R$)", largura: 12, chaves: ["custo r", "custo", "custo unitario"] },
  { campo: "categoria", titulo: "Categoria", largura: 24, chaves: ["categoria"] },
] as const;

type Campo = (typeof COLUNAS_MODELO)[number]["campo"];

export interface LinhaImportada {
  /** número da linha na planilha (para a pessoa achar) */
  linha: number;
  titulo: string;
  preco: number | null;
  quantidade: number;
  codigo_barras: string | null;
  grade: string;
  custo: number | null;
  categoria: string | null;
  erro: string | null;
}

export interface Existente extends Comparavel { id: string; sku: string; estoque_atual: number }

export interface ItemPrevia extends LinhaImportada {
  /** "novo" = cria; "existe" = já tem na loja (soma a quantidade, se marcado); "erro" = não importa */
  situacao: "novo" | "existe" | "erro";
  existente?: Existente;
  /** linhas da planilha juntadas nesta (mesmo produto repetido) */
  juntadas: number;
}

const titulo = (v: unknown) => normalizarNome(String(v ?? "")).replace(/\s+/g, " ").trim();

/** Acha a linha de títulos e o índice de cada coluna. Sem título reconhecido, usa a ordem do modelo. */
export function mapearColunas(linhas: Linha[]): { inicio: number; indice: Record<Campo, number> } {
  for (let r = 0; r < Math.min(linhas.length, 10); r++) {
    const cab = (linhas[r] ?? []).map(titulo);
    const indice = {} as Record<Campo, number>;
    for (const c of COLUNAS_MODELO) {
      indice[c.campo] = cab.findIndex((h) => (c.chaves as readonly string[]).some((k) => h === k || (k.length > 4 && h.startsWith(k))));
    }
    if (indice.titulo >= 0 && indice.preco >= 0) return { inicio: r + 1, indice };
  }
  const indice = Object.fromEntries(COLUNAS_MODELO.map((c, i) => [c.campo, i])) as Record<Campo, number>;
  return { inicio: 0, indice };
}

/** Lê as linhas da planilha no formato do modelo. Linha em branco é ignorada; linha sem nome ou preço vira erro. */
export function lerLinhasProdutos(linhas: Linha[]): LinhaImportada[] {
  const { inicio, indice } = mapearColunas(linhas);
  const val = (l: Linha, c: Campo) => (indice[c] >= 0 ? l[indice[c]] : null);
  const out: LinhaImportada[] = [];
  for (let r = inicio; r < linhas.length; r++) {
    const l = linhas[r] ?? [];
    if (l.every((x) => x == null || String(x).trim() === "")) continue;
    const nome = String(val(l, "titulo") ?? "").replace(/\s+/g, " ").trim();
    const preco = lerNumero(val(l, "preco"));
    const qtdTxt = String(val(l, "quantidade") ?? "").trim();
    const qtd = qtdTxt ? lerNumero(qtdTxt) : 0;
    const custoTxt = String(val(l, "custo") ?? "").trim();
    const custo = custoTxt ? lerNumero(custoTxt) : null;
    const grade = String(val(l, "grade") ?? "").trim().toUpperCase().slice(0, 3) || "A";
    let erro: string | null = null;
    if (!nome) erro = "sem nome";
    else if (preco == null || preco < 0) erro = "preço vazio ou inválido";
    else if (qtd == null || qtd < 0) erro = "quantidade inválida";
    else if (custoTxt && (custo == null || custo < 0)) erro = "custo inválido";
    out.push({
      linha: r + 1,
      titulo: nome,
      preco,
      quantidade: qtd != null && qtd > 0 ? qtd : 0,
      codigo_barras: String(val(l, "codigo_barras") ?? "").replace(/\D/g, "") || null,
      grade,
      custo,
      categoria: String(val(l, "categoria") ?? "").trim() || null,
      erro,
    });
  }
  return out;
}

/**
 * Prévia da importação: junta as linhas repetidas da própria planilha (mesmo nome ou código de barras, mesma grade,
 * somando a quantidade) e marca o que já existe na loja.
 */
export function montarPrevia(linhas: LinhaImportada[], existentes: Existente[]): ItemPrevia[] {
  const comErro = linhas.filter((l) => l.erro);
  const validas = linhas.filter((l) => !l.erro);
  const { linhas: unicas } = unificarLinhas(validas);
  const out: ItemPrevia[] = unicas.map((u) => {
    // quantas outras linhas da planilha foram juntadas neste item (mesma grade e mesmo código de barras ou nome)
    const iguais = validas.filter((v) => v.grade === u.grade && (
      (!!u.codigo_barras && v.codigo_barras === u.codigo_barras) || normalizarNome(v.titulo) === normalizarNome(u.titulo))).length;
    const juntadas = Math.max(0, iguais - 1);
    const achado = acharDuplicado(existentes, { titulo: u.titulo, codigo_barras: u.codigo_barras });
    return achado
      ? { ...u, situacao: "existe" as const, existente: achado.item, juntadas }
      : { ...u, situacao: "novo" as const, juntadas };
  });
  return [...out, ...comErro.map((l) => ({ ...l, situacao: "erro" as const, juntadas: 0 }))].sort((a, b) => a.linha - b.linha);
}

/** Baixa a planilha modelo (.xlsx) com as colunas que o sistema exige e uma aba de instruções. */
export async function baixarModeloProdutos() {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Produtos");
  ws.columns = COLUNAS_MODELO.map((c) => ({ header: c.titulo, key: c.campo, width: c.largura }));
  const cab = ws.getRow(1);
  cab.height = 22;
  cab.eachCell((cel, n) => {
    const obrig = COLUNAS_MODELO[n - 1].titulo.endsWith("*");
    cel.font = { bold: true, color: { argb: obrig ? "FF000000" : "FF333333" } };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: obrig ? "FFF7AC03" : "FFFFE7A8" } };
    cel.alignment = { vertical: "middle" };
    cel.border = { bottom: { style: "thin" } };
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const col of ["B", "F"]) ws.getColumn(col).numFmt = "#,##0.00";

  const ins = wb.addWorksheet("Como preencher");
  ins.columns = [{ width: 26 }, { width: 90 }];
  const linhas: [string, string][] = [
    ["Como preencher", ""],
    ["", "Preencha a aba \"Produtos\": um produto por linha, a partir da linha 2. Não mude os títulos da linha 1."],
    ["Nome do produto *", "Obrigatório. Ex.: Liquidificador Mondial Turbo 550W 220V"],
    ["Preço de venda (R$) *", "Obrigatório. Ex.: 89,90"],
    ["Quantidade", "Estoque inicial. Vazio = 0 (cadastra sem estoque)."],
    ["Código de barras", "Opcional. Só números (EAN)."],
    ["Grade (A, B, C ou D)", "Opcional. Vazio = A."],
    ["Custo (R$)", "Opcional. Custo unitário."],
    ["Categoria", "Opcional."],
    ["", ""],
    ["Repetidos", "O mesmo produto em duas linhas (mesmo nome ou código de barras, mesma grade) entra uma vez só, com a quantidade somada."],
    ["Já cadastrado", "Produto que já existe na loja não é duplicado: a quantidade pode ser somada no estoque dele (você escolhe na prévia)."],
    ["Exemplo", "Liquidificador Mondial Turbo 550W 220V | 89,90 | 3 | 7899882312345 | A | 45,00 | Eletroportáteis"],
  ];
  linhas.forEach(([a, b], i) => {
    const r = ins.getRow(i + 1);
    r.values = [a, b];
    if (i === 0) r.font = { bold: true, size: 14 };
    else r.getCell(1).font = { bold: true };
    r.getCell(2).alignment = { wrapText: true, vertical: "top" };
  });

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "modelo-cadastro-de-produtos.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

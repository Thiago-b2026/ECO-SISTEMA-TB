// Cadastro de produtos em lote por planilha (tela Produtos → Cadastro).
// O modelo é o mesmo da planilha de lote (Pallet, Qtd, Condição, Descrição, Valor Unit…), mais o código de barras no fim.
import { limparNomeProduto } from "@/lib/limpar-nome";
import { colunaParaIndice, custoPercentual, lerNumero } from "@/lib/precificacao";
import { acharDuplicado, indiceParecidos, normalizarNome, unificarLinhas, type Comparavel, type Parecido } from "@/lib/duplicados";
import type { Linha } from "@/lib/planilha";

/**
 * Informações que o cadastro usa e em que coluna (letra) ficam na planilha modelo.
 * O modelo é o mesmo da planilha de lote (Baixar/Exportar do lote e do PrecificaLote), com o código de barras a mais no fim.
 * `chaves` = jeitos aceitos de escrever o título da coluna.
 */
export const COLUNAS_MODELO = [
  { campo: "titulo", letra: "D", rotulo: "Nome do produto", titulo: "Descrição do Item", obrigatorio: true, chaves: ["nome do produto", "nome", "produto", "descricao", "titulo"] },
  { campo: "preco", letra: "E", rotulo: "Preço de venda", titulo: "Valor Unit", obrigatorio: true, chaves: ["preco de venda r", "preco de venda", "preco", "valor", "preco venda"] },
  { campo: "quantidade", letra: "B", rotulo: "Quantidade", titulo: "Qtd", obrigatorio: false, chaves: ["quantidade", "qtd", "qtde", "estoque"] },
  { campo: "codigo_barras", letra: "K", rotulo: "Cód. barras (EAN)", titulo: "Código de Barras", obrigatorio: false, chaves: ["codigo de barras", "codigo barras", "ean", "gtin", "cod barras"] },
  { campo: "grade", letra: "C", rotulo: "Grade", titulo: "Condição\n(Grade)", obrigatorio: false, chaves: ["grade a b c ou d", "grade", "condicao"] },
  { campo: "custo", letra: "G", rotulo: "Custo", titulo: "Custo Unit", obrigatorio: false, chaves: ["custo r", "custo", "custo unitario"] },
  { campo: "categoria", letra: "H", rotulo: "Categoria", titulo: "Categoria", obrigatorio: false, chaves: ["categoria"] },
  { campo: "link", letra: "I", rotulo: "Link do anúncio", titulo: "Link do Anúncio Encontrado", obrigatorio: false, chaves: ["link do anuncio encontrado", "link do anuncio", "link"] },
] as const;

/** Títulos da planilha de lote, na ordem (A até J). É o modelo usado para exportar, importar e baixar. */
export const CABECALHO_LOTE = ["Pallet", "Qtd", "Condição\n(Grade)", "Descrição do Item", "Valor Unit", "Valor Total", "Custo Unit", "Categoria", "Link do Anúncio Encontrado", "Codigo"];

/** Planilha no modelo do lote? Devolve em que linha (1, 2, 3…) começam os produtos, ou null. */
export function linhaModeloLote(linhas: Linha[]): number | null {
  const modelo = CABECALHO_LOTE.map(titulo);
  for (let r = 0; r < Math.min(linhas.length, 15); r++) {
    const cab = (linhas[r] ?? []).map(titulo);
    if (modelo.every((t, i) => cab[i] === t)) return r + 2;
  }
  return null;
}

export type Campo = (typeof COLUNAS_MODELO)[number]["campo"];

/** Em que coluna (letra) está cada informação e em que linha começam os produtos — igual à importação do lote. */
export interface MapaColunas { colunas: Record<Campo, string>; linhaInicial: number }
/** Padrão = planilha modelo do sistema (a mesma do lote: títulos na linha 7, produtos a partir da 8). */
export const MAPA_PADRAO: MapaColunas = {
  colunas: Object.fromEntries(COLUNAS_MODELO.map((c) => [c.campo, c.letra])) as Record<Campo, string>,
  linhaInicial: 8,
};

/** Converte as letras em índices. Nome e preço são obrigatórios; o resto pode ficar em branco. */
export function indicesDoMapa(mapa: MapaColunas): { inicio: number; indice: Record<Campo, number> } {
  const indice = {} as Record<Campo, number>;
  for (const c of COLUNAS_MODELO) {
    const letra = (mapa.colunas[c.campo] ?? "").trim();
    const i = letra ? colunaParaIndice(letra) : -1;
    if (letra && i < 0) throw new Error(`Coluna "${letra}" de ${c.rotulo} não é uma letra de coluna válida (ex.: A, B, AA).`);
    if (i < 0 && (c.campo === "titulo" || c.campo === "preco")) throw new Error(`Informe a coluna (letra) de ${c.rotulo}.`);
    indice[c.campo] = i;
  }
  return { inicio: Math.max(1, Math.floor(mapa.linhaInicial) || 1) - 1, indice };
}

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
  link: string | null;
  erro: string | null;
}

export interface Existente extends Comparavel { id: string; sku: string; estoque_atual: number; preco_venda?: number | null; ml_link?: string | null }

export interface ItemPrevia extends LinhaImportada {
  /** "novo" = cria; "existe" = já tem na loja (soma a quantidade, se marcado); "parecido" = a pessoa escolhe somar ou criar; "erro" = não importa */
  situacao: "novo" | "existe" | "parecido" | "erro";
  existente?: Existente;
  /** nome parecido com um cadastro da loja (mesmo anúncio, modelo ou quase as mesmas palavras) */
  parecido?: Parecido<Existente>;
  /** linhas da planilha juntadas nesta (mesmo produto repetido) */
  juntadas: number;
}

const titulo = (v: unknown) => normalizarNome(String(v ?? "")).replace(/\s+/g, " ").trim();

/** Acha a linha de títulos e o índice de cada coluna; null se não reconhecer (precisa pelo menos de nome e preço). */
function acharTitulos(linhas: Linha[]): { inicio: number; indice: Record<Campo, number> } | null {
  for (let r = 0; r < Math.min(linhas.length, 15); r++) {
    const cab = Array.from(linhas[r] ?? [], titulo);
    const indice = {} as Record<Campo, number>;
    for (const c of COLUNAS_MODELO) {
      indice[c.campo] = cab.findIndex((h) => (c.chaves as readonly string[]).some((k) => h === k || (k.length > 4 && h.startsWith(k))));
    }
    if (indice.titulo >= 0 && indice.preco >= 0) return { inicio: r + 1, indice };
  }
  return null;
}

/** Igual a acharTitulos, mas sem título reconhecido usa as colunas do modelo. */
export function mapearColunas(linhas: Linha[]): { inicio: number; indice: Record<Campo, number> } {
  return acharTitulos(linhas) ?? indicesDoMapa(MAPA_PADRAO);
}

const letraDaColuna = (i: number): string => (i < 0 ? "" : i < 26 ? String.fromCharCode(65 + i) : letraDaColuna(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

/** Reconhece a planilha pelos títulos e devolve as letras e a primeira linha para preencher a tela; null se não reconhecer. */
export function reconhecerPlanilha(linhas: Linha[]): MapaColunas | null {
  const m = acharTitulos(linhas);
  if (!m) return null;
  return {
    colunas: Object.fromEntries(COLUNAS_MODELO.map((c) => [c.campo, letraDaColuna(m.indice[c.campo])])) as Record<Campo, string>,
    linhaInicial: m.inicio + 1,
  };
}

/**
 * Lê as linhas da planilha. Com `mapa`, usa as letras das colunas e a primeira linha informadas (como no lote);
 * sem `mapa`, acha os títulos do modelo sozinho. Linha em branco é ignorada; linha sem nome ou preço vira erro.
 * Custo vazio ou zero na planilha = sem custo; com `percCusto`, vira essa % do preço de venda.
 */
export function lerLinhasProdutos(linhas: Linha[], mapa?: MapaColunas, percCusto?: number | null): LinhaImportada[] {
  const { inicio, indice } = mapa ? indicesDoMapa(mapa) : mapearColunas(linhas);
  const val = (l: Linha, c: Campo) => (indice[c] >= 0 ? l[indice[c]] : null);
  const out: LinhaImportada[] = [];
  for (let r = inicio; r < linhas.length; r++) {
    const l = linhas[r] ?? [];
    if (l.every((x) => x == null || String(x).trim() === "")) continue;
    const nome = limparNomeProduto(String(val(l, "titulo") ?? ""));
    const preco = lerNumero(val(l, "preco"));
    const qtdTxt = String(val(l, "quantidade") ?? "").trim();
    const qtd = qtdTxt ? lerNumero(qtdTxt) : 0;
    const custoTxt = String(val(l, "custo") ?? "").trim();
    const custoLido = custoTxt ? lerNumero(custoTxt) : null;
    const custo = custoLido || (percCusto ? custoPercentual(preco, percCusto) : null);
    const link = String(val(l, "link") ?? "").trim();
    const grade = String(val(l, "grade") ?? "").trim().toUpperCase().slice(0, 3) || "A";
    let erro: string | null = null;
    if (!nome) erro = "sem nome";
    else if (preco == null || preco < 0) erro = "preço vazio ou inválido";
    else if (qtd == null || qtd < 0) erro = "quantidade inválida";
    else if (custoTxt && (custoLido == null || custoLido < 0)) erro = "custo inválido";
    out.push({
      linha: r + 1,
      titulo: nome,
      preco,
      quantidade: qtd != null && qtd > 0 ? qtd : 0,
      codigo_barras: String(val(l, "codigo_barras") ?? "").replace(/\D/g, "") || null,
      grade,
      custo,
      categoria: String(val(l, "categoria") ?? "").trim() || null,
      link: /^https?:\/\//i.test(link) ? link : null,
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
  const acharParecido = indiceParecidos(existentes);
  const out: ItemPrevia[] = unicas.map((u) => {
    // quantas outras linhas da planilha foram juntadas neste item (mesma grade e mesmo código de barras ou nome)
    const iguais = validas.filter((v) => v.grade === u.grade && (
      (!!u.codigo_barras && v.codigo_barras === u.codigo_barras) || normalizarNome(v.titulo) === normalizarNome(u.titulo))).length;
    const juntadas = Math.max(0, iguais - 1);
    const achado = acharDuplicado(existentes, { titulo: u.titulo, codigo_barras: u.codigo_barras });
    return achado
      ? { ...u, situacao: "existe" as const, existente: achado.item, juntadas }
      : (() => {
          const par = acharParecido({ titulo: u.titulo, codigo_barras: u.codigo_barras, ml_link: u.link })[0];
          return par ? { ...u, situacao: "parecido" as const, parecido: par, juntadas } : { ...u, situacao: "novo" as const, juntadas };
        })();
  });
  return [...out, ...comErro.map((l) => ({ ...l, situacao: "erro" as const, juntadas: 0 }))].sort((a, b) => a.linha - b.linha);
}

/** Baixa a planilha modelo (.xlsx) com as colunas que o sistema exige e uma aba de instruções. */
export async function baixarModeloProdutos() {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Planilha1");
  ws.mergeCells("A2:B2");
  ws.mergeCells("C2:I4");
  ws.getCell("C2").value = "CADASTRO DE PRODUTOS";
  ws.getCell("C2").font = { bold: true, size: 18 };
  ws.getCell("C2").alignment = { vertical: "middle", horizontal: "center" };
  const cab = ws.getRow(7);
  const obrigatorios = new Set<string>(COLUNAS_MODELO.filter((c) => c.obrigatorio).map((c) => c.titulo));
  [...CABECALHO_LOTE, "Código de Barras"].forEach((t, k) => {
    const cel = cab.getCell(k + 1);
    cel.value = t;
    cel.font = { bold: true };
    cel.fill = { type: "pattern", pattern: "solid", fgColor: { argb: obrigatorios.has(t) ? "FFF7AC03" : "FFFFE7A8" } };
    cel.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cel.border = { bottom: { style: "thin" } };
  });
  cab.height = 30;
  [11, 7, 10, 60, 12, 13, 12, 22, 50, 10, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: "frozen", ySplit: 7 }];
  for (const col of ["E", "F", "G"]) ws.getColumn(col).numFmt = "#,##0.00";
  ws.getColumn("K").numFmt = "0"; // código de barras inteiro, sem virar 7,89E+12

  const ins = wb.addWorksheet("Como preencher");
  ins.columns = [{ width: 10 }, { width: 28 }, { width: 90 }];
  const linhas: [string, string, string][] = [
    ["Como preencher", "", ""],
    ["", "", "Preencha a aba \"Planilha1\": um produto por linha, a partir da linha 8. É o mesmo modelo da planilha de lote; o sistema reconhece as colunas sozinho."],
    ["Coluna", "Informação", "Como preencher"],
    ["A", "Pallet", "Não é usado no cadastro (só na importação de lote)."],
    ["B", "Qtd", "Estoque inicial. Vazio = 0 (cadastra sem estoque)."],
    ["C", "Condição (Grade)", "A, B, C ou D. Vazio = A."],
    ["D", "Descrição do Item *", "Obrigatório: nome do produto. Ex.: Liquidificador Mondial Turbo 550W 220V"],
    ["E", "Valor Unit *", "Obrigatório: preço de venda. Ex.: 89,90"],
    ["F", "Valor Total", "Não precisa preencher."],
    ["G", "Custo Unit", "Opcional. Vazio ou zero: usa a % de custo informada na tela de importação."],
    ["H", "Categoria", "Opcional."],
    ["I", "Link do Anúncio Encontrado", "Opcional. Fica guardado no cadastro do produto."],
    ["J", "Codigo", "Não é usado no cadastro: o sistema gera o SKU."],
    ["K", "Código de Barras", "Opcional. Só números (EAN)."],
    ["", "", ""],
    ["", "Outra planilha", "Pode usar uma planilha sua: se o sistema não reconhecer os títulos, troque a letra de cada coluna e a primeira linha com produto."],
    ["", "Repetidos", "O mesmo produto em duas linhas (mesmo nome ou código de barras, mesma grade) entra uma vez só, com a quantidade somada."],
    ["", "Já cadastrado", "Produto que já existe na loja não é duplicado: a quantidade pode ser somada no estoque dele (você escolhe na prévia)."],
  ];
  linhas.forEach(([x, y, z], i) => {
    const r = ins.getRow(i + 1);
    r.values = [x, y, z];
    if (i === 0) r.font = { bold: true, size: 14 };
    else if (i === 2) r.font = { bold: true };
    else { r.getCell(1).font = { bold: true }; r.getCell(2).font = { bold: true }; }
    r.getCell(1).alignment = { horizontal: "center" };
    r.getCell(3).alignment = { wrapText: true, vertical: "top" };
  });

  await baixarXlsx(wb, "modelo-cadastro-de-produtos.xlsx");
}

async function baixarXlsx(wb: { xlsx: { writeBuffer: () => Promise<ArrayBuffer> } }, nome: string) {
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Resultado da importação de uma linha (chave = linha da planilha). */
export type ResultadoLinha = { status: "somado" | "erro"; motivo?: string };

/** Itens que entram no relatório de duplicados: já cadastrados na loja ou repetidos na própria planilha. */
export function duplicadosDaPrevia(previa: ItemPrevia[]): ItemPrevia[] {
  return previa.filter((p) => p.situacao === "existe" || (p.situacao === "novo" && p.juntadas > 0));
}

/** Uma linha do relatório: o que foi aproveitado (só a quantidade) e o que ficou como estava no cadastro. */
export function linhaRelatorio(p: ItemPrevia, somar: boolean, resultado?: ResultadoLinha) {
  const antes = p.existente ? Number(p.existente.estoque_atual) : null;
  const vaiSomar = p.situacao === "existe" && somar && p.quantidade > 0;
  let situacao: string;
  if (p.situacao === "novo") situacao = `Repetido ${p.juntadas + 1}x na planilha: cadastrado uma vez só, com a quantidade somada`;
  else if (!vaiSomar) situacao = p.quantidade > 0 ? "Já cadastrado: não somou (opção desmarcada)" : "Já cadastrado: quantidade 0, nada a somar";
  else if (!resultado) situacao = `Já cadastrado: vai somar ${p.quantidade} no estoque`;
  else if (resultado.status === "erro") situacao = `Erro ao somar: ${resultado.motivo ?? ""}`;
  else situacao = `Já cadastrado: somou ${p.quantidade} no estoque`;
  const somou = vaiSomar && (!resultado || resultado.status === "somado");
  return {
    linha: p.linha,
    produtoPlanilha: p.titulo,
    codigoBarras: p.codigo_barras ?? "",
    cadastrado: p.existente?.titulo ?? "",
    sku: p.existente?.sku ?? "",
    precoCadastro: p.existente?.preco_venda ?? null,
    precoPlanilha: p.preco,
    estoqueAntes: antes,
    quantidade: vaiSomar ? p.quantidade : 0,
    estoqueDepois: antes != null ? antes + (somou ? p.quantidade : 0) : null,
    juntadas: p.juntadas,
    situacao,
  };
}

/** Relatório (.xlsx) dos produtos duplicados: já cadastrados (só a quantidade é aproveitada) e repetidos na planilha. */
export async function baixarRelatorioDuplicados(previa: ItemPrevia[], opc: { somar: boolean; resultado?: Map<number, ResultadoLinha>; lojaNome?: string; arquivo?: string }) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Duplicados");
  const itens = duplicadosDaPrevia(previa).map((p) => linhaRelatorio(p, opc.somar, opc.resultado?.get(p.linha)));
  ws.addRow([`Produtos duplicados na importação${opc.lojaNome ? ` · ${opc.lojaNome}` : ""}${opc.arquivo ? ` · ${opc.arquivo}` : ""}`]).font = { bold: true, size: 13 };
  ws.addRow([`${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · Do produto já cadastrado só a quantidade é aproveitada (somada no estoque); nome, preço e o resto do cadastro não mudam.`]);
  ws.addRow([]);
  const cab = ws.addRow(["Linha da planilha", "Produto na planilha", "Código de barras", "Produto já cadastrado", "SKU", "Preço do cadastro (mantido)",
    "Preço da planilha (não usado)", "Estoque antes", "Quantidade somada", "Estoque depois", "Linhas repetidas juntadas", "Situação"]);
  cab.font = { bold: true };
  cab.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE7A8" } }; c.alignment = { wrapText: true, vertical: "middle" }; });
  for (const r of itens) {
    ws.addRow([r.linha, r.produtoPlanilha, r.codigoBarras, r.cadastrado, r.sku, r.precoCadastro, r.precoPlanilha, r.estoqueAntes, r.quantidade, r.estoqueDepois, r.juntadas, r.situacao]);
  }
  const larg = [10, 42, 16, 42, 12, 14, 14, 10, 11, 10, 11, 60];
  larg.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  for (const c of [6, 7]) ws.getColumn(c).numFmt = "#,##0.00";
  ws.views = [{ state: "frozen", ySplit: 4 }];
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  await baixarXlsx(wb, `relatorio-duplicados-${hoje}.xlsx`);
}

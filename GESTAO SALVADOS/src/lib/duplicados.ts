// Trava de produto duplicado: compara código de barras e nome (sem maiúsculas, acentos, pontuação e espaços extras).
// Usada no "Inserir produto" do lote e no "Produto avulso" do cadastro.
import { codigosDeModelo } from "@/lib/similaridade";

/**
 * "Ventilador  Mondial 40cm - Preto!" → "ventilador mondial 40cm preto".
 * Unidades escritas de jeitos diferentes viram uma só: "1,8LT", "1,8 litros", "1.8 ltr" → "1 8l". (Igual a normalizar_nome no banco.)
 */
export function normalizarNome(t: string | null | undefined): string {
  return (t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d)\s*(litros?|ltrs?|lts?|l)(?![a-z])/g, "$1l")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const PALAVRAS_VAZIAS = new Set(["de", "da", "do", "das", "dos", "e", "com", "para", "p", "c", "a", "o", "em"]);
const palavras = (t: string) => normalizarNome(t).split(" ").filter((p) => p && !PALAVRAS_VAZIAS.has(p));

/**
 * Nome PARECIDO (não igual): um nome contém o outro inteiro (ex.: "Chaleira Elétrica Zentra" e "Chaleira Elétrica Zentra 1,8L"),
 * ou 80% das palavras iguais. Serve para avisar e pedir confirmação, não para bloquear.
 */
export function nomesParecidos(a: string, b: string): boolean {
  const na = normalizarNome(a);
  const nb = normalizarNome(b);
  if (!na || !nb || na === nb) return false;
  const pa = palavras(a);
  const pb = palavras(b);
  if (pa.length === 0 || pb.length === 0) return false;
  const sa = new Set(pa);
  const sb = new Set(pb);
  const comuns = [...sa].filter((x) => sb.has(x)).length;
  const menor = Math.min(sa.size, sb.size);
  // contém o outro inteiro (pelo menos 2 palavras em comum, para "Livro" não bater com todos os livros)
  if (comuns === menor && comuns >= 2) return true;
  return comuns / Math.max(sa.size, sb.size) >= 0.8;
}

/** Lista os parecidos (até 5), para a pessoa conferir antes de cadastrar. Usa a comparação completa (palavras, modelo e anúncio). */
export function acharParecidos<T extends Comparavel>(lista: T[], novo: ComparavelML, ignorarId?: (x: T) => boolean): T[] {
  if (normalizarNome(novo.titulo).length < 3) return [];
  return indiceParecidos(lista)(novo, ignorarId).slice(0, 5).map((p) => p.item);
}

// ── Comparação "é o mesmo produto escrito diferente?" ──────────────────────────────────────────────
// Pega o que a trava de nome igual deixa passar: ordem das palavras, plural, "700 ML" × "700ml",
// mesmo código de modelo (MPN-01-BF, L-99, PBP90A) e mesmo anúncio do Mercado Livre.
// 220V × 127V e códigos de barras diferentes NÃO são o mesmo produto.

const VAZIAS_PARECIDO = new Set([...PALAVRAS_VAZIAS, "un", "und", "unid", "cor", "kit"]);
const UNIDADES = "ml|l|g|kg|mg|w|v|cm|mm|m|pol|hz|mah|gb|tb|pcs|pc";

/** Guarda o resultado por nome (comparar 3.000 cadastros chama a mesma conta muitas vezes). */
function lembrar<R>(fn: (t: string) => R): (t: string) => R {
  const m = new Map<string, R>();
  return (t) => {
    let r = m.get(t);
    if (r === undefined) {
      if (m.size > 50_000) m.clear();
      r = fn(t);
      m.set(t, r);
    }
    return r;
  };
}

/** Palavras do nome para comparar: sem acento e palavras vazias, número grudado na unidade e sem plural. */
export const palavrasChave = lembrar(palavrasChaveSemCache);
function palavrasChaveSemCache(t: string): Set<string> {
  const n = normalizarNome(t).replace(new RegExp(`(\\d) (${UNIDADES})(?= |$)`, "g"), "$1$2");
  const out = new Set<string>();
  for (let w of n.split(" ")) {
    if (!w || VAZIAS_PARECIDO.has(w)) continue;
    if (w.length > 3 && w.endsWith("s") && !/\d/.test(w)) w = w.slice(0, -1);
    out.add(w);
  }
  return out;
}

/** Número do anúncio do Mercado Livre no link (MLB-1234567890 ou MLB1234567890). */
export function anuncioML(link: string | null | undefined): string | null {
  const m = /MLB-?(\d{6,})/i.exec(link ?? "");
  return m ? m[1] : null;
}

/**
 * Código de modelo de verdade (MPN-01-BF → "mpn01bf", PBP90A, L-1100): começa com letra e não é medida.
 * Fica de fora o que é só número com unidade: 128gb, 1080p, 3000k, 250mg, 12v/24v, 38x58cm, 1x40.
 */
export const modelosDoNome = lembrar((t: string): string[] =>
  codigosDeModelo(t).filter((c) => /^[a-z]/.test(c) && !/^(\d+[a-z]{0,3})+$/.test(c)).sort());

const voltagem = lembrar((t: string): "220" | "127" | null => {
  const n = normalizarNome(t);
  if (/(^| )bivolt( |$)/.test(n)) return null;
  if (/(^| )220 ?v?( |$)/.test(n)) return "220";
  if (/(^| )(127|110) ?v?( |$)/.test(n)) return "127";
  return null;
});

export type MotivoParecido = "anuncio" | "modelo" | "palavras" | "nome";
export const TEXTO_PARECIDO: Record<MotivoParecido, string> = {
  anuncio: "mesmo anúncio do Mercado Livre",
  modelo: "mesmo código de modelo",
  palavras: "mesmas palavras em outra ordem",
  nome: "nome parecido",
};

export interface ComparavelML extends Comparavel { ml_link?: string | null }
export interface Parecido<T> { item: T; forte: boolean; motivo: MotivoParecido; nota: number }

/** Mesmo produto escrito diferente? forte = quase certeza (anúncio, modelo ou mesmas palavras); fraco = conferir. */
export function compararProdutos(a: ComparavelML, b: ComparavelML): { forte: boolean; motivo: MotivoParecido; nota: number } | null {
  const ea = soDigitos(a.codigo_barras);
  const eb = soDigitos(b.codigo_barras);
  if (ea.length >= 8 && eb.length >= 8 && ea !== eb) return null; // códigos de barras diferentes: outro produto
  const va = voltagem(a.titulo);
  const vb = voltagem(b.titulo);
  if (va && vb && va !== vb) return null; // 220V × 127V
  const pa = palavrasChave(a.titulo);
  const pb = palavrasChave(b.titulo);
  if (!pa.size || !pb.size) return null;
  const comuns = [...pa].filter((x) => pb.has(x)).length;
  const jaccard = comuns / (pa.size + pb.size - comuns);
  const ml = anuncioML(a.ml_link);
  if (ml && ml === anuncioML(b.ml_link)) return { forte: true, motivo: "anuncio", nota: 100 };
  const ma = modelosDoNome(a.titulo);
  const mb = modelosDoNome(b.titulo);
  if (ma.length && ma.some((c) => mb.includes(c)) && jaccard >= 0.3) {
    // "Aspirador AP-36" × "Kit 2 Filtros AP-36": acessório do mesmo modelo não é o mesmo produto (fica só para conferir)
    const acessorio = (x: string) => /(^| )(kit|filtros?|refil|refis|capas?|peliculas?|suportes?|pecas?|reparo|jarra|copo|tampa|lamina)( |$)/.test(normalizarNome(x));
    const forte = acessorio(a.titulo) === acessorio(b.titulo);
    return { forte, motivo: "modelo", nota: forte ? 95 : 60 };
  }
  if (comuns === pa.size && comuns === pb.size) return { forte: true, motivo: "palavras", nota: 90 };
  // 60% das palavras iguais; ou um contém o outro inteiro com 3+ palavras e metade das palavras iguais
  // (nome genérico curto, tipo "CALÇA JEANS", não vira parecido de toda calça)
  const contem = comuns === Math.min(pa.size, pb.size) && comuns >= 3;
  if (jaccard >= 0.6 || (contem && jaccard >= 0.5)) return { forte: false, motivo: "nome", nota: Math.round(jaccard * 80) };
  return null;
}

/**
 * Índice para comparar muitos produtos rápido (lançar lote de 1.500 itens contra 3.000 cadastros).
 * Devolve uma função que lista os parecidos de um produto novo, do mais provável para o menos.
 */
/** iguais: também devolve nome igual (entre lojas é o caso principal; dentro da loja a trava de duplicado já cuida). */
export function indiceParecidos<T extends ComparavelML>(lista: T[], opcoes: { iguais?: boolean } = {}) {
  const porPalavra = new Map<string, number[]>();
  const porAnuncio = new Map<string, number[]>();
  lista.forEach((x, i) => {
    for (const w of palavrasChave(x.titulo)) porPalavra.set(w, [...(porPalavra.get(w) ?? []), i]);
    const ml = anuncioML(x.ml_link);
    if (ml) porAnuncio.set(ml, [...(porAnuncio.get(ml) ?? []), i]);
  });
  const limite = Math.max(60, lista.length * 0.05); // palavra muito comum ("preto", "kit") não serve para achar candidato
  return (novo: ComparavelML, ignorar?: (x: T) => boolean): Parecido<T>[] => {
    const cand = new Set<number>(porAnuncio.get(anuncioML(novo.ml_link) ?? "") ?? []);
    for (const w of palavrasChave(novo.titulo)) {
      const l = porPalavra.get(w);
      if (l && l.length <= limite) l.forEach((i) => cand.add(i));
    }
    const out: Parecido<T>[] = [];
    for (const i of cand) {
      const x = lista[i];
      if (ignorar?.(x)) continue;
      if (!opcoes.iguais && normalizarNome(x.titulo) === normalizarNome(novo.titulo)) continue; // igual: é a trava de duplicado que cuida
      const r = compararProdutos(novo, x);
      if (r) out.push({ item: x, ...r });
    }
    return out.sort((p, q) => q.nota - p.nota);
  };
}

/** Pares de cadastros que parecem o mesmo produto (para a tela "Possíveis repetidos"). */
export function paresRepetidos<T extends ComparavelML & { id: string }>(lista: T[], opcoes: { iguais?: boolean } = {}): { a: T; b: T; forte: boolean; motivo: MotivoParecido; nota: number }[] {
  const achar = indiceParecidos(lista, opcoes);
  const vistos = new Set<string>();
  const out: { a: T; b: T; forte: boolean; motivo: MotivoParecido; nota: number }[] = [];
  for (const a of lista) {
    for (const p of achar(a, (x) => x.id === a.id)) {
      const k = [a.id, p.item.id].sort().join("|");
      if (vistos.has(k)) continue;
      vistos.add(k);
      out.push({ a, b: p.item, forte: p.forte, motivo: p.motivo, nota: p.nota });
    }
  }
  return out.sort((p, q) => q.nota - p.nota);
}

const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

export interface Comparavel {
  titulo: string;
  codigo_barras?: string | null;
}

export type MotivoDuplicado = "codigo" | "nome";

/** Por que cadastrar mesmo sendo parecido (vai gravado no produto e aparece na Auditoria). */
export const MOTIVOS_OUTRO_PRODUTO = ["Outra cor", "Outro tamanho", "Outra voltagem", "Outro modelo", "Outra quantidade na embalagem", "Outro motivo"] as const;

export const TEXTO_MOTIVO: Record<MotivoDuplicado, string> = {
  codigo: "mesmo código de barras",
  nome: "mesmo nome",
};

/**
 * Procura na lista um produto igual ao novo. Código de barras igual vale mais que nome igual.
 * Devolve o primeiro encontrado e o motivo, ou null.
 */
export function acharDuplicado<T extends Comparavel>(lista: T[], novo: Comparavel, ignorarId?: (x: T) => boolean): { item: T; motivo: MotivoDuplicado } | null {
  const ean = soDigitos(novo.codigo_barras);
  const nome = normalizarNome(novo.titulo);
  const candidatos = ignorarId ? lista.filter((x) => !ignorarId(x)) : lista;
  if (ean.length >= 8) {
    const porCodigo = candidatos.find((x) => soDigitos(x.codigo_barras) === ean);
    if (porCodigo) return { item: porCodigo, motivo: "codigo" };
  }
  if (nome.length >= 3) {
    const porNome = candidatos.find((x) => normalizarNome(x.titulo) === nome);
    if (porNome) return { item: porNome, motivo: "nome" };
  }
  return null;
}

/** Modelo do produto para juntar linhas: códigos de modelo (ex.: "pmo23b") e a voltagem, se tiver. */
export type ModeloDe = (titulo: string) => { chave: string; volt: string | null } | null;

/**
 * Junta as linhas repetidas de uma planilha de lote em uma só, somando a quantidade.
 * Mesmo produto (sempre com a mesma grade) quando:
 *  - tem o mesmo código de barras; ou
 *  - tem o mesmo nome normalizado; ou
 *  - (com `modeloDe`) tem o mesmo código de modelo ("Microondas PMO23B 220v" = "Micro-ondas PMO23B") e a voltagem não briga
 *    (220V × 127V não junta; sem voltagem junta com qualquer uma).
 * Códigos de barras diferentes nunca juntam. Fica o nome da primeira linha; o valor da planilha vira a média ponderada.
 */
export function unificarLinhas<T extends { titulo: string; codigo_barras?: string | null; grade?: string | null; quantidade: number; valor_planilha?: number | null; _pallet?: string | null }>(
  linhas: T[],
  modeloDe?: ModeloDe,
): { linhas: T[]; juntadas: number } {
  type Grupo = { item: T; cod: string | null; volt: string | null; somaValor: number; qtdValor: number };
  const porNome = new Map<string, Grupo>();
  const porCodigo = new Map<string, Grupo>();
  const porModelo = new Map<string, Grupo[]>();
  const grupos: Grupo[] = [];
  let juntadas = 0;
  const codigoBate = (g: Grupo, cod: string | null) => !(cod && g.cod && cod !== g.cod);
  for (const l of linhas) {
    // pallet entra na chave: o mesmo produto em pallets diferentes continua separado
    const grade = `${(l._pallet ?? "").toUpperCase()}#${(l.grade ?? "A").toUpperCase()}`;
    const cod = l.codigo_barras?.replace(/\D/g, "") || null;
    const kNome = `${grade}|${normalizarNome(l.titulo)}`;
    const kCod = cod ? `${grade}|${cod}` : null;
    const mod = modeloDe?.(l.titulo) ?? null;
    const kMod = mod ? `${grade}|${mod.chave}` : null;
    let g = kCod ? porCodigo.get(kCod) : undefined;
    if (!g) {
      const n = porNome.get(kNome);
      if (n && codigoBate(n, cod)) g = n;
    }
    if (!g && kMod) {
      g = (porModelo.get(kMod) ?? []).find((x) => codigoBate(x, cod) && (!mod!.volt || !x.volt || mod!.volt === x.volt));
    }
    const v = l.valor_planilha ?? null;
    if (g) {
      g.item.quantidade += l.quantidade;
      if (v != null) { g.somaValor += v * l.quantidade; g.qtdValor += l.quantidade; }
      if (!g.cod && cod) { g.cod = cod; g.item.codigo_barras = cod; porCodigo.set(`${grade}|${cod}`, g); }
      if (!g.volt && mod?.volt) g.volt = mod.volt;
      juntadas++;
      continue;
    }
    const novo: Grupo = { item: { ...l }, cod, volt: mod?.volt ?? null, somaValor: v != null ? v * l.quantidade : 0, qtdValor: v != null ? l.quantidade : 0 };
    grupos.push(novo);
    if (!porNome.has(kNome)) porNome.set(kNome, novo);
    if (kCod) porCodigo.set(kCod, novo);
    if (kMod) porModelo.set(kMod, [...(porModelo.get(kMod) ?? []), novo]);
  }
  for (const g of grupos) {
    if (g.qtdValor > 0 && "valor_planilha" in g.item) g.item.valor_planilha = Math.round((g.somaValor / g.qtdValor) * 100) / 100;
  }
  return { linhas: grupos.map((g) => g.item), juntadas };
}

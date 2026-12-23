// Acesso a dados de lotes/itens e o "robô" que processa a fila de busca no ML.
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { codigosDeModelo, notaSemelhanca, situacaoPelaNota } from "@/lib/similaridade";
import { buscarNoSite, VerificacaoML } from "@/lib/captura-ml";
import {
  ARREDONDAMENTO_PADRAO,
  custoPercentual,
  precoSugerido,
  type ConfigArredondamento,
} from "@/lib/precificacao";

export type LoteTipo = "manual" | "planilha";
export type LoteStatus = "em_criacao" | "disponivel" | "vendido";
export type ItemStatus = "pendente" | "sucesso" | "similar" | "nao_encontrado" | "aprovado" | "erro";
export type Ocorrencia = "nao_chegou" | "avaria_total" | "avaria_parcial";

export const STATUS_LOTE_LABEL: Record<LoteStatus, string> = {
  em_criacao: "Em criação",
  disponivel: "Disponível",
  vendido: "Vendido",
};
export const STATUS_ITEM_LABEL: Record<ItemStatus, string> = {
  pendente: "Na fila",
  sucesso: "Sucesso",
  similar: "Similar",
  nao_encontrado: "Não encontrado",
  aprovado: "Aprovado",
  erro: "Erro",
};
export const OCORRENCIA_LABEL: Record<Ocorrencia, string> = {
  nao_chegou: "Não chegou",
  avaria_total: "Avaria total",
  avaria_parcial: "Avaria parcial",
};

export type OrdemBusca = "nome" | "link";

export interface Lote {
  id: string;
  loja_id: string;
  nome: string;
  observacao: string | null;
  tipo: LoteTipo;
  status: LoteStatus;
  rateio: "percentual" | "valor_pago";
  perc_custo: number;
  perc_desconto: number;
  valor_pago: number | null;
  similaridade_min: number;
  /** por onde o robô começa quando a planilha trouxe o link: nome (padrão) ou link */
  ordem_busca?: OrdemBusca;
  arquivo_nome: string | null;
  created_at: string;
}

export interface LoteResumo extends Lote {
  loja_nome: string;
  total_itens: number;
  produtos_unicos: number;
  categorias: number;
  qtd_pallets: number;
  valor_venda: number;
  valor_custo: number;
  qtd_pendente: number;
  qtd_sucesso: number;
  qtd_similar: number;
  qtd_nao_encontrado: number;
  qtd_aprovado: number;
  /** itens (linhas) que já viraram produto no estoque — vem da migration 0043 (pode faltar antes dela) */
  itens_lancados?: number;
  /** itens que ainda NÃO estão no estoque (não aparecem no PDV), fora os que não chegaram/avaria total */
  itens_fora_estoque?: number;
  /** desses, os prontos para lançar agora (aprovado e com preço) */
  itens_prontos_lancar?: number;
}

export interface Candidato {
  id: string;
  tipo: "produto" | "item";
  titulo: string;
  preco: number | null;
  preco_original: number | null;
  foto: string | null;
  link: string | null;
  gtin: string | null;
  marca: string | null;
  modelo: string | null;
  categoria_id: string | null;
  similaridade: number | null;
}

export interface Item {
  id: string;
  lote_id: string;
  pallet_id: string | null;
  sku: string;
  origem: "busca" | "manual" | "planilha";
  status: ItemStatus;
  termo: string | null;
  codigo_barras: string | null;
  titulo: string;
  categoria: string | null;
  marca: string | null;
  grade: string;
  quantidade: number;
  ml_id: string | null;
  ml_link: string | null;
  foto_url: string | null;
  preco_ml: number | null;
  preco_ml_original: number | null;
  valor_planilha: number | null;
  /** link e código que vieram na planilha importada */
  link_planilha?: string | null;
  codigo_planilha?: string | null;
  preco_venda: number | null;
  custo_unit: number | null;
  similaridade: number | null;
  candidatos: Candidato[] | null;
  ocorrencia: Ocorrencia | null;
  operador_id: string | null;
  origem_item_id: string | null;
  tipo_derivado: "desmembrado" | "avaria_parcial" | null;
  /** produto do estoque criado (ou somado) ao lançar; null = ainda não está no estoque */
  lancado_produto_id?: string | null;
  /** etiquetas já impressas deste item ("x/y impressos") */
  etiquetas_impressas?: number;
  created_at: string;
}

export interface Pallet {
  id: string;
  lote_id: string;
  codigo: string;
}

// ------------------------------------------------------------ leitura
/** filtroLoja null = todas as lojas que o usuário pode ver */
/** Lotes de TODOS os locais liberados para a pessoa (a RLS confere). O lote aparece em qualquer loja; a coluna "Local" diz onde está o estoque. */
export async function listarLotes(): Promise<LoteResumo[]> {
  return fetchAllRows<LoteResumo>(() => supabase.from("lotes_resumo").select("*").order("created_at", { ascending: false }).order("id"));
}

/**
 * Exclui o lote (itens e pallets saem junto, por cascade). Usado na lista (menu ⋮) e dentro do lote.
 * Não exclui se o lote já lançou produtos no estoque (senão sumiriam estoque e vendas ligados a ele).
 * Pede confirmação; devolve true se excluiu.
 */
export async function excluirLoteConfirmando(lote: { id: string; nome: string }, totalItens: number): Promise<boolean> {
  const [{ count, error: e1 }, { count: somados }] = await Promise.all([
    supabase.from("produtos").select("id", { count: "exact", head: true }).eq("lote_id", lote.id),
    // itens somados a produtos que já existiam (não criam produto com lote_id, mas já mexeram no estoque)
    supabase.from("lote_itens").select("id", { count: "exact", head: true }).eq("lote_id", lote.id).not("lancado_produto_id", "is", null),
  ]);
  if (e1) throw new Error(e1.message);
  const lancados = Math.max(count ?? 0, somados ?? 0);
  if (lancados) throw new Error(`O lote "${lote.nome}" já tem ${lancados} produtos lançados no estoque e não pode ser excluído.`);
  if (!window.confirm(`EXCLUIR o lote "${lote.nome}" e seus ${totalItens} itens? Não dá para desfazer.`)) return false;
  const { error, count: apagados } = await supabase.from("lotes").delete({ count: "exact" }).eq("id", lote.id);
  if (error) throw new Error(error.message);
  if (!apagados) throw new Error("Sem permissão para excluir este lote (só administrador ou gerente).");
  return true;
}

export async function carregarLote(id: string) {
  const [{ data: lote, error }, itens, { data: pallets }] = await Promise.all([
    // maybeSingle: lote excluído (ou de loja sem acesso) volta vazio, sem erro técnico
    supabase.from("lotes").select("*").eq("id", id).maybeSingle(),
    fetchAllRows<Item>(() => supabase.from("lote_itens").select("*").eq("lote_id", id).order("created_at", { ascending: false })),
    supabase.from("pallets").select("*").eq("lote_id", id).order("codigo"),
  ]);
  if (error) throw error;
  return { lote: (lote as Lote | null) ?? null, itens, pallets: (pallets ?? []) as Pallet[] };
}

export async function carregarConfig(): Promise<ConfigArredondamento> {
  const { data } = await supabase.from("config_precificacao").select("arredondamento").eq("id", 1).maybeSingle();
  return { ...ARREDONDAMENTO_PADRAO, ...((data?.arredondamento as Partial<ConfigArredondamento>) ?? {}) };
}

// ------------------------------------------------------------ busca no ML
/** O Mercado Livre responde em inglês; traduz os casos de bloqueio. */
export function traduzirErroML(msg: string): string {
  if (/forbidden|unauthorized|policies|invalid access token|invalid_token/i.test(msg)) {
    return "O Mercado Livre recusou a busca (acesso negado). Peça ao administrador para reconectar a conta em Lotes → Configuração Mercado Livre. Enquanto isso, use \"Inserir sem buscar\".";
  }
  return msg;
}
export type TipoBusca = "ean" | "nome" | "link";

export async function buscarML(tipo: TipoBusca, valor: string, limite = 3): Promise<Candidato[]> {
  return (await buscarMLComAviso(tipo, valor, limite)).candidatos;
}

/** Igual a buscarML, mais o aviso quando o resultado não é o anúncio exato (link bloqueado pelo ML → parecidos pelo nome). */
export async function buscarMLComAviso(tipo: TipoBusca, valor: string, limite = 3): Promise<{ candidatos: Candidato[]; aviso: string | null }> {
  const { data, error } = await supabase.functions.invoke("ml-buscar", { body: { tipo, valor, limite } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    if (body?.detalhe) console.warn("Mercado Livre:", body.detalhe);
    if (body?.tentativas?.length) console.info("Mercado Livre (tentativas):", body.tentativas.join(" | "));
    const e = new Error(traduzirErroML(body?.erro ?? error.message)) as Error & { status?: number };
    e.status = ctx?.status;
    throw e;
  }
  if (data?.tentativas?.length) console.info(`Mercado Livre "${valor}" (tentativas):`, data.tentativas.join(" | "));
  return { candidatos: (data?.candidatos ?? []) as Candidato[], aviso: (data?.aviso as string | null) ?? null };
}

/**
 * Preço de venda quando o ML não informa o preço: o Valor Unit da planilha, sem desconto nem arredondamento.
 * Só no modelo de planilha com o link do anúncio (nas outras, o valor pode não ser preço de venda).
 */
export function precoDaPlanilha(item: Pick<Item, "valor_planilha" | "link_planilha">): number | null {
  return item.link_planilha && Number(item.valor_planilha) > 0 ? Number(item.valor_planilha) : null;
}

/** Campos do item calculados a partir do candidato escolhido e da regra do lote. */
export function camposDoCandidato(c: Candidato, lote: Lote, cfg: ConfigArredondamento, item?: Pick<Item, "valor_planilha" | "link_planilha">) {
  const precoRef = item?.valor_planilha ?? c.preco;
  return {
    ml_id: c.id,
    ml_tipo: c.tipo,
    ml_link: c.link,
    foto_url: c.foto,
    titulo: c.titulo,
    marca: c.marca,
    // a categoria da planilha vale mais que o código do ML (antes era apagada na busca)
    categoria: item?.link_planilha ? undefined : c.categoria_id,
    codigo_barras: c.gtin ?? undefined,
    preco_ml: c.preco,
    preco_ml_original: c.preco_original,
    similaridade: c.similaridade,
    preco_venda: precoSugerido(c.preco, lote.perc_desconto, cfg) ?? (item ? precoDaPlanilha(item) : null),
    custo_unit: lote.rateio === "percentual" ? custoPercentual(precoRef, lote.perc_custo) : undefined,
  };
}

// ------------------------------------------------------------ robô da planilha
/**
 * Processa os itens "pendente" do lote buscando cada um no ML pelo nome.
 * Roda no navegador enquanto a tela estiver aberta, 1 item por vez,
 * esperando quando o ML pede (erro 429).
 */
/** Busca no ML: pela BUSCA DO SITE (aba do robô, extensão 1.1+) e, se falhar ou vier vazio, pelo catálogo (API). */
export function criarBuscador(abaSite: Window | null) {
  let viaSite = 0;
  const buscar = async (tipo: TipoBusca, valor: string): Promise<Candidato[]> => {
    if (tipo === "nome" && abaSite && !abaSite.closed) {
      // Depois de muitas buscas seguidas o ML faz uma checagem automática que se resolve sozinha:
      // espera 30 s e tenta de novo (até 2 vezes). Não contorna nada; se continuar, para e a pessoa resolve na aba.
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          const r = await buscarNoSite(abaSite, valor);
          await new Promise((ok) => setTimeout(ok, 2500)); // ritmo calmo entre buscas
          if (r.length) { viaSite++; return r; }
          break;
        } catch (e) {
          if (!(e instanceof VerificacaoML)) break;
          if (tentativa === 2) throw e;
          await new Promise((ok) => setTimeout(ok, 30000));
        }
      }
    }
    return buscarComEspera(tipo, valor);
  };
  return { buscar, viaSite: () => viaSite };
}

/**
 * Busca UM item e devolve o que gravar nele (status, produto escolhido, opções).
 * Mesma regra do robô: nota nova, escolhe a melhor, 2ª busca pelo código do modelo, "não encontrado" não preenche produto.
 * Se a planilha trouxe o link do anúncio, usa os dois caminhos na ordem escolhida no lote (nome → link ou link → nome):
 * o segundo só entra quando o primeiro não bate. Erro VerificacaoML sobe para quem chamou.
 * oficial = consulta oficial (API), sem a aba do site: começa pelo link (traz o produto exato) e não insiste por falta de preço
 * (a API quase nunca informa; entra o preço da planilha).
 */
export async function buscarItem(
  item: Pick<Item, "termo" | "titulo" | "codigo_barras" | "valor_planilha" | "link_planilha">,
  lote: Lote,
  cfg: ConfigArredondamento,
  buscar: (tipo: TipoBusca, valor: string) => Promise<Candidato[]>,
  oficial = false,
): Promise<Record<string, unknown>> {
  const termo = item.termo ?? item.titulo;
  const tipo: TipoBusca = item.codigo_barras && /^\d{8,14}$/.test(item.codigo_barras) ? "ean" : "nome";
  const ordenar = (cs: Candidato[]) => [...cs].sort((a, b) => (b.similaridade ?? 0) - (a.similaridade ?? 0));
  const notar = (cs: Candidato[]) =>
    ordenar(cs.map((c) => ({ ...c, similaridade: tipo === "ean" ? 100 : notaSemelhanca(termo, c.titulo, c.preco, item.valor_planilha).nota })));

  async function porNome(): Promise<Candidato[]> {
    let cs = notar(await buscar(tipo, tipo === "ean" ? item.codigo_barras! : termo));
    // fraco e o termo tem código de modelo: tenta de novo pelo nome do produto + código (ex.: "Micro-ondas MHP35S2")
    const codigos = tipo === "nome" ? codigosDeModelo(termo) : [];
    if (codigos.length && (cs[0]?.similaridade ?? 0) < lote.similaridade_min) {
      try {
        const principal = termo.split(/\s+/).find((w) => !/\d/.test(w)) ?? "";
        const extra = notar(await buscar("nome", `${principal} ${codigos[0]}`.trim()));
        const vistos = new Set(cs.map((c) => c.id));
        cs = ordenar([...cs, ...extra.filter((c) => !vistos.has(c.id))]);
      } catch (e) {
        if (e instanceof VerificacaoML) throw e;
        /* segunda tentativa é bônus: segue com o que tem */
      }
    }
    return cs;
  }
  // Anúncio exato do link vem sem nota (100). Quando o ML não deixa ler o link, vêm parecidos pelo nome do link: ganham nota normal.
  const exatos = new Set<string>();
  const porLink = async (): Promise<Candidato[]> =>
    ordenar((await buscar("link", item.link_planilha!)).map((c) => {
      if (c.similaridade == null) exatos.add(c.id);
      return { ...c, similaridade: c.similaridade == null ? 100 : notaSemelhanca(termo, c.titulo, c.preco, item.valor_planilha).nota };
    }));

  const etapas = !item.link_planilha ? [porNome] : oficial || lote.ordem_busca === "link" ? [porLink, porNome] : [porNome, porLink];
  let cands: Candidato[] = [];
  let falha: unknown = null;
  for (const etapa of etapas) {
    try {
      const vistos = new Set(cands.map((c) => c.id));
      cands = ordenar([...cands, ...(await etapa()).filter((c) => !vistos.has(c.id))]);
    } catch (e) {
      if (e instanceof VerificacaoML) throw e;
      falha = e; // um caminho falhou: tenta o outro
    }
    // bateu e tem preço: não precisa do outro caminho
    if (cands.length && (oficial || cands[0].preco != null) && (cands[0].similaridade ?? 0) >= lote.similaridade_min) break;
  }
  if (cands.length === 0 && falha) throw falha;
  cands = cands.slice(0, 5);
  // limpa o produto de uma busca anterior (senão continua aparecendo o anúncio errado)
  const vazio = { titulo: termo, ml_id: null, ml_link: null, foto_url: null, preco_ml: null, preco_ml_original: null, preco_venda: null, marca: null };
  if (cands.length === 0) return { status: "nao_encontrado", candidatos: [], ...vazio };
  const melhor = cands[0];
  const sim = melhor.similaridade ?? 0;
  let status: ItemStatus = tipo === "ean" && !item.link_planilha ? "sucesso" : situacaoPelaNota(sim, lote.similaridade_min);
  // o ML não informou o preço: entra o da planilha. Produto EXATO do link = sucesso; só parecido pelo nome = a pessoa confere
  if (status === "sucesso" && item.link_planilha && melhor.preco == null && !(exatos.has(melhor.id) && precoDaPlanilha(item) != null)) status = "similar";
  if (status === "nao_encontrado") return { status, similaridade: sim, candidatos: cands, ...vazio };
  return { ...camposDoCandidato({ ...melhor, similaridade: sim }, lote, cfg, item), titulo: melhor.titulo, status, candidatos: cands };
}

export async function processarFila(
  lote: Lote,
  cfg: ConfigArredondamento,
  aoProgredir: (feitos: number, total: number) => void,
  parar: () => boolean,
  /** Aba do robô (extensão 1.1+): busca na página de BUSCA do site, como o robô do PrecificaLote. Sem ela: catálogo (API). */
  abaSite: Window | null = null,
  /** oficial: consulta oficial, sem abrir o site · limite: só os primeiros N da fila (para testar) */
  opcoes: { oficial?: boolean; limite?: number } = {},
): Promise<{ feitos: number; erros: number; aviso?: string; viaSite: number }> {
  const { buscar, viaSite } = criarBuscador(abaSite);
  const fila = await fetchAllRows<Item>(() =>
    supabase.from("lote_itens").select("*").eq("lote_id", lote.id).eq("status", "pendente").order("created_at").order("id"),
  );
  const pendentes = opcoes.limite ? fila.slice(0, opcoes.limite) : fila;
  let feitos = 0;
  let erros = 0;
  aoProgredir(0, pendentes.length);
  let proximo = 0;
  let aviso: string | undefined;
  async function trabalhar() {
   while (!aviso && !parar() && proximo < pendentes.length) {
    const item = pendentes[proximo++];
    let patch: Record<string, unknown>;
    try {
      patch = await buscarItem(item, lote, cfg, buscar, opcoes.oficial);
    } catch (e) {
      // ML pediu verificação na aba do robô: para tudo (o item continua na fila) e avisa
      if (e instanceof VerificacaoML) { aviso = e.message; return; }
      erros++;
      patch = { status: "erro" };
    }
    // consulta oficial: erro fica como erro (dá para reprocessar); o resto já sai pronto, sem conferir um por um
    if (opcoes.oficial && patch.status !== "erro")
      patch = { ...patch, ...fecharPelaPlanilha(item, patch as Pick<Item, "status" | "similaridade">) };
    const { error } = await supabase.from("lote_itens").update(limpar(patch)).eq("id", item.id);
    if (error) erros++;
    feitos++;
    aoProgredir(feitos, pendentes.length);
   }
  }
  // na aba do site é um por vez; na consulta oficial, vários juntos
  await Promise.all(Array.from({ length: opcoes.oficial ? BUSCAS_JUNTAS : 1 }, trabalhar));
  return { feitos, erros, aviso, viaSite: viaSite() };
}

/** Buscas ao mesmo tempo na consulta oficial. */
const BUSCAS_JUNTAS = 5;
/** Nota mínima para aproveitar a FOTO de um anúncio parecido. */
export const NOTA_FOTO = 85;

/**
 * Similar, não encontrado ou erro, com nome e valor na planilha: fica com o nome e o preço DA PLANILHA e vai para Sucesso.
 * Do ML aproveita só a foto, e só se o anúncio for bem parecido. null = não se aplica (já é Sucesso ou a planilha não tem valor).
 */
export function fecharPelaPlanilha(
  item: Pick<Item, "termo" | "titulo" | "valor_planilha" | "link_planilha">,
  achado: Pick<Item, "status" | "similaridade">,
): Record<string, unknown> | null {
  const preco = precoDaPlanilha(item);
  if (preco == null || !["similar", "nao_encontrado", "erro"].includes(achado.status)) return null;
  const base = { status: "sucesso" as ItemStatus, titulo: item.termo ?? item.titulo, preco_venda: preco };
  if (achado.status === "similar" && (achado.similaridade ?? 0) >= NOTA_FOTO) return base;
  return { ...base, similaridade: null, foto_url: null, ml_id: null, ml_link: null, marca: null, preco_ml: null, preco_ml_original: null };
}

/** Fecha pela planilha os similares, não encontrados e com erro que já foram buscados. Devolve quantos mudaram. */
export async function usarDadosDaPlanilha(itens: Item[]): Promise<number> {
  const alvo = itens.filter((i) => fecharPelaPlanilha(i, i) != null);
  for (let k = 0; k < alvo.length; k += 20) {
    const rs = await Promise.all(alvo.slice(k, k + 20).map((i) =>
      supabase.from("lote_itens").update(fecharPelaPlanilha(i, i)!).eq("id", i.id)));
    const erro = rs.find((r) => r.error)?.error;
    if (erro) throw new Error(erro.message);
  }
  return alvo.length;
}

async function buscarComEspera(tipo: TipoBusca, valor: string): Promise<Candidato[]> {
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    try {
      return await buscarML(tipo, valor, 5);
    } catch (e) {
      if ((e as { status?: number }).status === 429) {
        await new Promise((ok) => setTimeout(ok, 3000 * (tentativa + 1)));
        continue;
      }
      throw e;
    }
  }
  throw new Error("Mercado Livre ocupado");
}

/** Remove chaves undefined (para não sobrescrever com null sem querer). */
export function limpar<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Código de pallet válido (até 15 letras/números, hífen ou sublinhado): "Pallet 1" → "PALLET-1". */
export function codigoPallet(nome: string): string {
  return nome
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .trim().toUpperCase()
    .replace(/[\s./]+/g, "-")
    .replace(/[^A-Z0-9_-]/g, "")
    .replace(/-+/g, "-").replace(/^-|-$/g, "")
    .slice(0, 15);
}

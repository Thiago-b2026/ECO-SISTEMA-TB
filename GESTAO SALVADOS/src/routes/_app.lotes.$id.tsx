import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft, Bot, Check, PackageCheck, ChevronDown, ChevronUp, Eye, EyeOff, ExternalLink, Loader2, Plus, RotateCcw, Search, Square, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import {
  camposDoCandidato, carregarConfig, carregarLote, excluirLoteConfirmando, limpar, OCORRENCIA_LABEL, precoDaPlanilha, fecharPelaPlanilha, NOTA_FOTO, processarFila, usarDadosDaPlanilha, STATUS_ITEM_LABEL, STATUS_LOTE_LABEL,
  type Candidato, type Item, type ItemStatus, type Lote, type LoteStatus, type Ocorrencia, type Pallet,
} from "@/lib/lotes";
import { ARREDONDAMENTO_PADRAO, custoPercentual, lerNumero, margem, precoSugerido, type ConfigArredondamento } from "@/lib/precificacao";
import { fmtBRL } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { InserirProdutoDialog } from "@/components/lotes/inserir-produto-dialog";
import { AvariaDialog, DesmembrarDialog } from "@/components/lotes/acoes-item";
import { TransferirLoteDialog } from "@/components/lotes/transferir-lote-dialog";
import { PalletsDialog } from "@/components/lotes/pallets-dialog";
import { GraficosLote } from "@/components/lotes/graficos-lote";
import { ArrowRightLeft, BarChart3, ImagePlus, Printer, Scissors, Share2, ShieldAlert } from "lucide-react";
import { EtiquetasDialog } from "@/components/etiquetas-dialog";
import { linhaNaoEhProduto } from "@/lib/similaridade";
import { abrirAbaRobo, candidatoDaCaptura, capturarPeloNavegador, extensaoBuscaSite, extensaoInstalada, versaoExtensao } from "@/lib/captura-ml";
import { EditarItemDialog } from "@/components/lotes/editar-item-dialog";
import { ConferirLancamentoDialog, montarConferencia, type Conferencia } from "@/components/lotes/conferir-lancamento-dialog";
import { Pencil } from "lucide-react";
import { useLoja } from "@/lib/loja";
import type { DadosEtiqueta } from "@/lib/etiquetas";
import { CompartilharPostDialog, dadosDoItem, EditorPostDialog } from "@/components/lotes/editor-post-dialog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/lotes/$id")({
  // ?acao=transferir: vem do menu ⋮ da lista de lotes e abre a transferência direto
  validateSearch: (s: Record<string, unknown>): { acao?: "transferir" } => (s.acao === "transferir" ? { acao: "transferir" } : {}),
  component: DetalheLote,
});

const COR_STATUS: Record<ItemStatus, string> = {
  pendente: "bg-muted text-foreground",
  sucesso: "bg-success/15 text-success",
  similar: "bg-warning/20 text-foreground",
  nao_encontrado: "bg-destructive/15 text-destructive",
  aprovado: "bg-primary/15 text-primary",
  erro: "bg-destructive/15 text-destructive",
};

function DetalheLote() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { role } = useAuth();
  const gestor = role === "admin" || role === "gerente";
  const [lote, setLote] = useState<Lote | null>(null);
  const [itens, setItens] = useState<Item[]>([]);
  const [pallets, setPallets] = useState<Pallet[]>([]);
  const [cfg, setCfg] = useState<ConfigArredondamento>(ARREDONDAMENTO_PADRAO);
  const [carregando, setCarregando] = useState(true);
  const [inserir, setInserir] = useState(false);
  const [verCusto, setVerCusto] = useState(false);
  const [busca, setBusca] = useState("");
  const [fPallet, setFPallet] = useState("");
  const [fStatus, setFStatus] = useState<ItemStatus | "">("");
  /** mostra só os itens que ainda NÃO estão no estoque (com o motivo em cada um) */
  const [soFora, setSoFora] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [mostrarConfig, setMostrarConfig] = useState(false);
  const [desmembrar, setDesmembrar] = useState<Item | null>(null);
  const [avaria, setAvaria] = useState<Item | null>(null);
  const [transferir, setTransferir] = useState(false);
  const [verPallets, setVerPallets] = useState(false);
  const { acao } = Route.useSearch();
  const [verGraficos, setVerGraficos] = useState(false);
  const [editorPost, setEditorPost] = useState(false);
  const [compartilhar, setCompartilhar] = useState<Item | null>(null);
  const [etiquetas, setEtiquetas] = useState<DadosEtiqueta[] | null>(null);
  const [editando, setEditando] = useState<Item | null>(null);
  const { lojas } = useLoja();
  // robô
  const [rodando, setRodando] = useState(false);
  /** conferência antes de lançar: itens parecidos com produto que já existe na loja */
  const [conferir, setConferir] = useState<Conferencia[] | null>(null);
  const [progresso, setProgresso] = useState({ feitos: 0, total: 0 });
  const pararRef = useRef(false);
  const [viaSite, setViaSite] = useState(false);
  const [qtdOficial, setQtdOficial] = useState("20");

  async function recarregar(silencioso = false) {
    if (!silencioso) setCarregando(true);
    try {
      const r = await carregarLote(id);
      setLote(r.lote);
      setItens(r.itens);
      setPallets(r.pallets);
    } catch (e) {
      toast.error("Não foi possível carregar o lote: " + (e as Error).message);
    } finally {
      setCarregando(false);
    }
  }
  useEffect(() => {
    recarregar();
    carregarConfig().then(setCfg);
    return () => {
      pararRef.current = true;
    };
  }, [id]);

  const contagem = useMemo(() => {
    const c: Record<string, number> = {};
    for (const i of itens) c[i.status] = (c[i.status] ?? 0) + 1;
    return c;
  }, [itens]);

  const visiveis = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return itens.filter(
      (i) =>
        (!fPallet || i.pallet_id === fPallet) &&
        (!fStatus || i.status === fStatus) &&
        (!soFora || (!i.lancado_produto_id && (i.ocorrencia == null || i.ocorrencia === "avaria_parcial"))) &&
        (!t || i.titulo.toLowerCase().includes(t) || i.sku.toLowerCase().includes(t) || (i.codigo_barras ?? "").includes(t) || (i.termo ?? "").toLowerCase().includes(t)),
    );
  }, [itens, busca, fPallet, fStatus, soFora]);

  // menu ⋮ → "Transferir produtos": abre a transferência assim que o lote carregar
  useEffect(() => {
    if (acao === "transferir" && lote && !carregando) {
      setTransferir(true);
      navigate({ to: "/lotes/$id", params: { id }, search: {}, replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acao, lote, carregando]);

  if (carregando && !lote) return <div className="p-6"><Loader2 className="animate-spin text-muted-foreground" /></div>;
  if (!lote)
    return (
      <div className="p-6">
        <Card className="mx-auto max-w-md space-y-3 p-6 text-center">
          <div className="text-lg font-semibold">Lote não encontrado</div>
          <p className="text-sm text-muted-foreground">
            Este lote não existe mais (pode ter sido excluído) ou é de uma loja que o seu usuário não tem liberada.
          </p>
          <Link to="/produtos" search={{ aba: "lotes" }} className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
            Ver a lista de lotes
          </Link>
        </Card>
      </div>
    );

  const contaNoTotal = (i: Item) => i.ocorrencia == null || i.ocorrencia === "avaria_parcial";
  const totalUn = itens.filter(contaNoTotal).reduce((s, i) => s + i.quantidade, 0);
  const venda = itens.filter(contaNoTotal).reduce((s, i) => s + (i.preco_venda ?? 0) * i.quantidade, 0);
  const custoTotal = itens.reduce((s, i) => s + (i.custo_unit ?? 0) * i.quantidade, 0);
  const lucro = venda - custoTotal;
  const palletNome = (pid: string | null) => pallets.find((p) => p.id === pid)?.codigo ?? "—";
  const nomeLoja = lojas.find((l) => l.id === lote.loja_id)?.nome;
  /** Item do lote → etiqueta "De (preço ML) / Por (preço de venda)". Sem preço de venda ou riscado: fica de fora. */
  const etiquetaDe = (i: Item): DadosEtiqueta | null =>
    i.preco_venda == null || !contaNoTotal(i) ? null
      : { lote_item_id: i.id, titulo: i.titulo, sku: i.sku, preco: i.preco_venda, precoDe: i.preco_ml, grade: i.grade, copias: Math.max(1, i.quantidade) };
  function imprimirItens(lista: Item[]) {
    const ets = lista.map(etiquetaDe).filter((x): x is DadosEtiqueta => x != null);
    if (ets.length === 0) return toast.info("Nenhum produto com preço de venda para imprimir.");
    if (ets.length < lista.length) toast.info(`${lista.length - ets.length} produto(s) sem preço de venda ou com ocorrência ficaram de fora.`);
    setEtiquetas(ets);
  }

  // ---------------------------------------------------------- ações de item
  async function atualizarItem(item: Item, patch: Partial<Item>) {
    setItens((xs) => xs.map((x) => (x.id === item.id ? { ...x, ...patch } : x)));
    const { error } = await supabase.from("lote_itens").update(patch).eq("id", item.id);
    if (error) {
      toast.error("Não foi possível salvar: " + error.message);
      recarregar(true);
    }
  }

  async function excluirItem(item: Item) {
    if (!window.confirm(`Excluir "${item.titulo}" do lote?`)) return;
    const { error } = await supabase.from("lote_itens").delete().eq("id", item.id);
    if (error) return toast.error(error.message);
    setItens((xs) => xs.filter((x) => x.id !== item.id));
  }

  async function escolherCandidato(item: Item, c: Candidato) {
    const patch = limpar({ ...camposDoCandidato(c, lote!, cfg, item), status: "aprovado" as ItemStatus });
    await atualizarItem(item, patch as Partial<Item>);
    setAberto(null);
  }

  // ---------------------------------------------------------- ações do lote
  async function salvarLote(patch: Partial<Lote>) {
    setLote((l) => (l ? { ...l, ...patch } : l));
    const { error } = await supabase.from("lotes").update(patch).eq("id", lote!.id);
    if (error) toast.error("Não foi possível salvar o lote: " + error.message);
  }

  async function reaplicarPrecos() {
    if (!window.confirm(`Recalcular o preço de venda${lote!.rateio === "percentual" ? " e o custo" : ""} de TODOS os itens pelo preço do ML, desconto e arredondamento atuais? Preços${lote!.rateio === "percentual" ? " e custos" : ""} editados à mão serão substituídos.`)) return;
    const alterados = itens.filter((i) => i.preco_ml != null);
    for (const i of alterados) {
      const patch: Partial<Item> = { preco_venda: precoSugerido(i.preco_ml, lote!.perc_desconto, cfg) };
      if (lote!.rateio === "percentual") patch.custo_unit = custoPercentual(i.valor_planilha ?? i.preco_ml, lote!.perc_custo);
      await supabase.from("lote_itens").update(patch).eq("id", i.id);
    }
    toast.success(`${alterados.length} itens recalculados.`);
    recarregar(true);
  }

  async function recalcularCusto() {
    if (!lote!.valor_pago) return toast.error("Informe o valor pago no lote primeiro.");
    if (!window.confirm("Recalcular o custo de TODOS os itens pelo valor pago no lote? Custos editados à mão serão substituídos.")) return;
    const { data, error } = await supabase.rpc("recalcular_custo_lote", { _lote_id: lote!.id });
    if (error) return toast.error(error.message);
    toast.success(`Custo de ${data} itens recalculado pelo valor pago.`);
    recarregar(true);
  }

  /** Antes de lançar: confere os itens parecidos com produto que já existe na loja (somar neste ou criar novo). */
  async function lancarEstoque() {
    const prontos = itens.filter((i) => i.status === "aprovado" && (i.ocorrencia == null || i.ocorrencia === "avaria_parcial") && (i.preco_venda ?? 0) > 0 && !i.lancado_produto_id);
    if (prontos.length === 0) return toast.info("Nenhum item aprovado com preço para lançar. Aprove os itens primeiro.");
    const aviso = toast.loading("Conferindo produtos parecidos no estoque da loja…");
    try {
      const lista = await montarConferencia(lote!.loja_id, prontos.map((i) => ({
        id: i.id, titulo: i.titulo, codigo_barras: i.codigo_barras, ml_link: i.ml_link, quantidade: i.quantidade, preco_venda: i.preco_venda, foto_url: i.foto_url,
      })));
      toast.dismiss(aviso);
      if (lista.length) return setConferir(lista);
    } catch (e) {
      toast.dismiss(aviso);
      // conferência falhou: segue como antes (o banco ainda soma nome igual e código de barras igual)
      toast.warning("Não deu para conferir os parecidos: " + (e as Error).message);
    }
    if (!window.confirm(`Lançar os itens APROVADOS deste lote no estoque de ${nomeLoja ?? "loja do lote"}? (até ${prontos.length} produtos; os que já foram lançados são ignorados. Produto que já existe na loja — mesmo código de barras ou nome — recebe a quantidade em vez de virar outro cadastro.)`)) return;
    await executarLancamento({});
  }

  async function executarLancamento(vinculos: Record<string, string>) {
    // o banco lança em partes (limite de 8 s do site): repete até não restar nenhum
    let novos = 0;
    let somados = 0;
    let subiram = 0;
    let pedidosPreco = 0;
    const aviso = toast.loading("Lançando no estoque… não feche a tela.");
    for (;;) {
      const { data, error } = await supabase.rpc("lancar_lote_estoque", { _lote_id: lote!.id, _vinculos: vinculos });
      if (error) {
        toast.dismiss(aviso);
        const feitos = novos + somados;
        toast.error(`${error.message}${feitos ? ` · ${feitos} itens já entraram no estoque; clique em Lançar de novo para continuar.` : " · Nada foi lançado; tente de novo."}`, { duration: 15000 });
        recarregar(true);
        return;
      }
      const r = (data ?? {}) as { novos?: number; somados?: number; restam?: number; precos_subiram?: number; pedidos_preco?: number };
      subiram += r.precos_subiram ?? 0;
      pedidosPreco += r.pedidos_preco ?? 0;
      const parte = (r.novos ?? 0) + (r.somados ?? 0);
      novos += r.novos ?? 0;
      somados += r.somados ?? 0;
      if (!r.restam || parte === 0) break;
      toast.loading(`Lançando no estoque… ${novos + somados} prontos, faltam ${r.restam}. Não feche a tela.`, { id: aviso });
    }
    toast.dismiss(aviso);
    if (novos + somados === 0) toast.info("Nada novo para lançar (já estavam no estoque).");
    else toast.success([novos ? `${novos} produto(s) novo(s) no estoque` : "", somados ? `${somados} somado(s) a produtos que já existiam` : ""].filter(Boolean).join(" · ") + ".");
    if (subiram || pedidosPreco) toast.info([subiram ? `${subiram} preço(s) subiram para o preço do lote em todos os locais` : "",
      pedidosPreco ? `${pedidosPreco} produto(s) vieram mais baratos: pedido de baixa de preço enviado para autorização` : ""].filter(Boolean).join(" · ") + ".", { duration: 12000 });
    recarregar(true);
  }

  async function excluirLote() {
    try {
      if (!(await excluirLoteConfirmando(lote!, itens.length))) return;
    } catch (e) {
      return toast.error((e as Error).message);
    }
    toast.success("Lote excluído.");
    navigate({ to: "/produtos", search: { aba: "lotes" } });
  }

  async function iniciarOficial() {
    pararRef.current = false;
    setViaSite(false);
    setRodando(true);
    try {
      const r = await processarFila(lote!, cfg, (feitos, total) => setProgresso({ feitos, total }), () => pararRef.current, null, { oficial: true, limite: Number(qtdOficial) || undefined });
      toast.success(`Busca terminou: ${r.feitos} itens${r.erros ? `, ${r.erros} com erro` : ""}. Agora é só clicar em Aprovar sucessos.`, { duration: 10000 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRodando(false);
      recarregar(true);
    }
  }

  async function usarPlanilha() {
    const alvo = itens.filter((i) => fecharPelaPlanilha(i, i) != null);
    if (!alvo.length) return toast.info("Nenhum item para resolver pela planilha.");
    if (!window.confirm(`Usar o nome e o preço da planilha em ${alvo.length} item(ns) similares, não encontrados ou com erro? A foto só fica nos bem parecidos (${NOTA_FOTO}% ou mais); os outros ficam sem foto. Todos vão para Sucesso, prontos para você aprovar.`)) return;
    try {
      toast.success(`${await usarDadosDaPlanilha(alvo)} itens com os dados da planilha.`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    recarregar(true);
  }

  /** Um item só, do mesmo jeito do produto avulso: abre o anúncio do link e a extensão lê foto, nome e preço. */
  async function buscarPeloLink(item: Item) {
    try {
      const c = candidatoDaCaptura(await capturarPeloNavegador(item.link_planilha!));
      await atualizarItem(item, limpar({ ...camposDoCandidato(c, lote!, cfg, item), status: "sucesso" as ItemStatus, candidatos: [c] }) as Partial<Item>);
      toast.success("Anúncio lido pelo link.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function iniciarRobo() {
    pararRef.current = false;
    // Extensão 1.1+: busca pela página de busca do site (como o robô do PrecificaLote). A aba abre aqui, no clique.
    const aba = extensaoBuscaSite() ? abrirAbaRobo() : null;
    if (extensaoBuscaSite() && !aba) toast.warning("O navegador bloqueou a aba do robô (pop-up). Buscando pelo catálogo; permita pop-ups deste site para usar a busca do site.");
    setViaSite(!!aba);
    setRodando(true);
    try {
      const r = await processarFila(lote!, cfg, (feitos, total) => setProgresso({ feitos, total }), () => pararRef.current, aba);
      if (r.aviso) toast.warning(r.aviso, { duration: 15000 });
      else toast.success(`Robô terminou: ${r.feitos} buscados${r.viaSite ? ` (${r.viaSite} pela busca do site)` : ""}${r.erros ? `, ${r.erros} com erro` : ""}.`);
      if (!r.aviso) aba?.close();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRodando(false);
      recarregar(true);
    }
  }

  // linhas da planilha que não são produto (SUBTOTAL, TOTAL…) e ainda não foram aprovadas
  const lixo = itens.filter((i) => i.status !== "aprovado" && i.origem === "planilha" && linhaNaoEhProduto(i.termo ?? i.titulo));
  async function removerLixo() {
    const lista = lixo.slice(0, 8).map((i) => "• " + (i.termo ?? i.titulo)).join("\n") + (lixo.length > 8 ? "\n…" : "");
    if (!window.confirm(`Remover ${lixo.length} linha(s) que não são produto?\n\n${lista}`)) return;
    const { error } = await supabase.from("lote_itens").delete().in("id", lixo.map((i) => i.id));
    if (error) return toast.error(error.message);
    toast.success(`${lixo.length} linha(s) removida(s).`);
    recarregar(true);
  }

  async function emMassa(de: ItemStatus[], para: ItemStatus, pergunta: string) {
    const alvo = itens.filter((i) => de.includes(i.status));
    if (alvo.length === 0) return toast.info("Nenhum item nessa situação.");
    if (!window.confirm(pergunta.replace("{n}", String(alvo.length)))) return;
    const { error } = await supabase.from("lote_itens").update({ status: para }).eq("lote_id", lote!.id).in("status", de);
    if (error) return toast.error(error.message);
    recarregar(true);
  }

  return (
    <div className="p-4 lg:p-6 space-y-4">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Link to="/produtos" search={{ aba: "lotes" }} className="mt-1 rounded-md border p-1.5 hover:bg-muted"><ArrowLeft className="size-4" /></Link>
          <div>
            <h1 className="text-2xl font-bold">{lote.nome}</h1>
            <p className="text-sm text-muted-foreground">
              {lote.tipo === "planilha" ? `Lote com planilha${lote.arquivo_nome ? ` · ${lote.arquivo_nome}` : ""}` : "Lote sem planilha"}
              {lote.observacao ? ` · ${lote.observacao}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={lote.status}
            disabled={!gestor}
            onChange={(e) => salvarLote({ status: e.target.value as LoteStatus })}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          >
            {Object.entries(STATUS_LOTE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <Button variant="outline" onClick={() => imprimirItens(visiveis)} disabled={visiveis.length === 0}><Printer /> Imprimir {visiveis.length === itens.length ? "todos" : `${visiveis.length} filtrados`}</Button>
          <Button variant="outline" onClick={() => setEditorPost(true)}><ImagePlus /> Editor de post</Button>
          <Button variant="outline" onClick={lancarEstoque} disabled={rodando}><PackageCheck /> Lançar no estoque</Button>
          {lote.tipo === "manual" && (
            <Button onClick={() => setInserir(true)}><Plus /> Inserir produto</Button>
          )}
        </div>
      </div>

      {/* Estoque: item de lote só aparece no PDV depois de lançado */}
      {(() => {
        const fora = itens.filter((i) => !i.lancado_produto_id && (i.ocorrencia == null || i.ocorrencia === "avaria_parcial"));
        if (fora.length === 0) return itens.length > 0 ? (
          <div className="rounded-md border border-success/40 bg-success/10 p-2 text-sm">✅ Todos os itens deste lote estão no estoque e aparecem no PDV.</div>
        ) : null;
        const prontos = fora.filter((i) => i.status === "aprovado" && (i.preco_venda ?? 0) > 0).length;
        const faltam = fora.length - prontos;
        return (
          <div className="flex flex-wrap items-center gap-3 rounded-md border-2 border-warning bg-warning/15 p-3">
            <div className="flex-1 text-sm">
              <div className="font-bold">⚠️ {fora.length} {fora.length === 1 ? "item ainda NÃO está" : "itens ainda NÃO estão"} no estoque — não aparecem no PDV.</div>
              <div className="text-xs">
                {prontos > 0 && <>{prontos} pronto(s) para lançar. </>}
                {faltam > 0 && <>{faltam} precisam de aprovação ou preço de venda antes. </>}
                Depois de lançar, o produto vai para Cadastro de produtos e já pode ser vendido.
              </div>
            </div>
            <Button variant={soFora ? "default" : "outline"} onClick={() => { setSoFora((v) => !v); setFStatus(""); setBusca(""); setFPallet(""); }}>
              {soFora ? "Mostrar todos os itens" : `Ver só os ${fora.length} que faltam`}
            </Button>
            {prontos > 0 && <Button onClick={lancarEstoque} disabled={rodando}><PackageCheck /> Lançar {prontos} no estoque</Button>}
          </div>
        );
      })()}

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Itens no lote</div>
          <div className="text-2xl font-bold">{totalUn}</div>
          <div className="text-xs text-muted-foreground">{itens.length} produtos únicos · {pallets.length} pallets</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            Custo total
            <button onClick={() => setVerCusto((v) => !v)} title="Mostrar/ocultar">{verCusto ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
          </div>
          <div className="text-2xl font-bold">{verCusto ? fmtBRL(custoTotal) : "•••••"}</div>
          <div className="text-xs text-muted-foreground">
            {lote.rateio === "percentual" ? `${lote.perc_custo}% do preço` : `rateio de ${lote.valor_pago != null ? fmtBRL(lote.valor_pago) : "—"}`}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Potencial de venda</div>
          <div className="text-2xl font-bold">{fmtBRL(venda)}</div>
          <div className="text-xs text-muted-foreground">Ticket médio {totalUn ? fmtBRL(venda / totalUn) : "—"}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted-foreground">Lucro estimado</div>
          <div className="text-2xl font-bold text-success">{verCusto ? fmtBRL(lucro) : "•••••"}</div>
          <div className="text-xs text-muted-foreground">{verCusto && venda > 0 ? `${((lucro / venda) * 100).toFixed(1)}% sobre a venda` : "clique no olho para ver"}</div>
        </Card>
      </div>

      {/* Configuração do lote */}
      <Card className="p-4 space-y-3">
        <button className="flex w-full items-center justify-between text-sm font-medium" onClick={() => setMostrarConfig((v) => !v)}>
          Parâmetros do lote: desconto {lote.perc_desconto}% · custo {lote.rateio === "percentual" ? `${lote.perc_custo}%` : "pelo valor pago"} · similaridade {lote.similaridade_min}%{lote.tipo === "planilha" ? ` · busca: ${lote.ordem_busca === "link" ? "link primeiro" : "nome primeiro"}` : ""}
          {mostrarConfig ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        {mostrarConfig && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <CampoNumero label="% desconto sobre ML" valor={lote.perc_desconto} onSalvar={(v) => salvarLote({ perc_desconto: v ?? 0 })} />
              <CampoNumero label="% de custo" valor={lote.perc_custo} onSalvar={(v) => salvarLote({ perc_custo: v ?? 0 })} />
              <CampoNumero label="Valor pago no lote (R$)" valor={lote.valor_pago} onSalvar={(v) => salvarLote({ valor_pago: v })} />
              <CampoNumero label="Similaridade mín. %" valor={lote.similaridade_min} onSalvar={(v) => salvarLote({ similaridade_min: Math.round(v ?? 70) })} />
              <div>
                <Label className="text-xs">Rateio do custo</Label>
                <select value={lote.rateio} onChange={(e) => salvarLote({ rateio: e.target.value as Lote["rateio"] })} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="percentual">% sobre o preço</option>
                  <option value="valor_pago">Valor pago no lote</option>
                </select>
              </div>
              {lote.tipo === "planilha" && (
                <div>
                  <Label className="text-xs">Robô busca primeiro por</Label>
                  <select value={lote.ordem_busca ?? "nome"} onChange={(e) => salvarLote({ ordem_busca: e.target.value as Lote["ordem_busca"] })} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    <option value="nome">Nome, depois link</option>
                    <option value="link">Link, depois nome</option>
                  </select>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={reaplicarPrecos}><RotateCcw /> Reaplicar preços e custo %</Button>
              <Button size="sm" variant="outline" onClick={recalcularCusto}>Recalcular custo pelo valor pago</Button>
              <Button size="sm" variant="outline" onClick={() => setVerPallets(true)}><Plus /> Pallets (criar / renomear)</Button>
              <Button size="sm" variant="outline" onClick={() => setTransferir(true)}><ArrowRightLeft /> Transferir itens para outro lote</Button>
              {gestor && <Button size="sm" variant="outline" className="text-destructive" onClick={excluirLote}><Trash2 /> Excluir lote</Button>}
            </div>
          </div>
        )}
      </Card>

      {/* Robô (planilha) */}
      {lote.tipo === "planilha" && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {(["", "pendente", "sucesso", "similar", "nao_encontrado", "erro", "aprovado"] as const).map((s) => (
                <Button key={s || "todos"} size="sm" variant={fStatus === s ? "default" : "outline"} onClick={() => setFStatus(s)}>
                  {s ? STATUS_ITEM_LABEL[s] : "Total"}: {s ? contagem[s] ?? 0 : itens.length}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {rodando ? (
                <Button variant="outline" onClick={() => (pararRef.current = true)}><Square /> Parar robô</Button>
              ) : (
                <>
                  <span className="flex items-center gap-1">
                    <Button title="Consulta oficial do Mercado Livre: não abre aba e usa o link da planilha. Sem preço no ML, entra o preço da planilha." onClick={iniciarOficial} disabled={!contagem.pendente}><Bot /> Buscar na fila</Button>
                    <select value={qtdOficial} onChange={(e) => setQtdOficial(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Quantos itens buscar">
                      <option value="20">só 20 (teste)</option>
                      <option value="200">200</option>
                      <option value="0">todos ({contagem.pendente ?? 0})</option>
                    </select>
                  </span>
                  <Button variant="outline" size="sm" title="Abre a busca do site numa aba (traz o preço do ML). Depois de poucas buscas o Mercado Livre costuma pedir verificação." onClick={iniciarRobo} disabled={!contagem.pendente}><ExternalLink /> Buscar abrindo o site</Button>
                </>
              )}
              {itens.some((i) => fecharPelaPlanilha(i, i) != null) && (
                <Button variant="outline" size="sm" title="Similares e não encontrados ficam com o nome e o preço da planilha, para aprovar todos juntos" onClick={usarPlanilha} disabled={rodando}><Check /> Resolver o resto pela planilha</Button>
              )}
              <Button variant="outline" size="sm" onClick={() => emMassa(["sucesso"], "aprovado", "Aprovar os {n} itens com Sucesso?")}><Check /> Aprovar sucessos</Button>
              <Button variant="outline" size="sm" onClick={() => emMassa(["nao_encontrado", "erro"], "pendente", "Mandar {n} itens (não encontrados/erro) de volta para a fila?")}><RotateCcw /> Reprocessar</Button>
              <Button variant="outline" size="sm" title="Busca de novo todos os itens ainda não aprovados (com a regra nova de semelhança)" onClick={() => emMassa(["sucesso", "similar", "nao_encontrado", "erro"], "pendente", "Refazer a busca de {n} itens ainda NÃO aprovados? (os aprovados ficam como estão; depois clique em Buscar na fila)")}><RotateCcw /> Refazer busca</Button>
              {lixo.length > 0 && (
                <Button variant="outline" size="sm" className="text-destructive" onClick={removerLixo}><Trash2 /> Remover {lixo.length} linha(s) que não são produto</Button>
              )}
            </div>
          </div>
          {!rodando && versaoExtensao() && !extensaoBuscaSite() && (
            <p className="rounded-md border border-warning bg-warning/15 p-2 text-xs">
              🧩 Sua extensão está na versão {versaoExtensao()}. Atualize para a 1.1 e o robô passa a buscar pela busca do site do Mercado Livre
              (acha anúncios fora do catálogo): baixe de novo em <a href="/extensao-salvados-lp.zip" download className="font-semibold text-primary underline">extensao-salvados-lp.zip</a>,
              descompacte por cima da pasta antiga e clique em ↻ (recarregar) na extensão em chrome://extensions. Depois aperte F5 aqui.
            </p>
          )}
          {!rodando && lote.tipo === "planilha" && !versaoExtensao() && (
            <p className="rounded-md bg-muted p-2 text-xs text-muted-foreground">
              Dica: com a extensão do Chrome instalada, o robô busca pela busca do site do Mercado Livre (mais anúncios, como o PrecificaLote). Instruções no Inserir produto → Link do anúncio.
            </p>
          )}
          {rodando && (
            <div className="space-y-1">
              <div className="text-sm">
                Robô buscando no Mercado Livre{viaSite ? " pela busca do site (aba do robô aberta — não feche)" : " pela consulta oficial"}… {progresso.feitos}/{progresso.total} — mantenha esta tela aberta.
              </div>
              <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-primary transition-all" style={{ width: `${progresso.total ? (progresso.feitos / progresso.total) * 100 : 0}%` }} /></div>
            </div>
          )}
        </Card>
      )}

      <div className="space-y-3">
        <Button size="sm" variant="outline" onClick={() => setVerGraficos((v) => !v)}><BarChart3 /> {verGraficos ? "Esconder gráficos" : "Ver gráficos (operador, categoria, dia)"}</Button>
        {verGraficos && <GraficosLote itens={itens} />}
      </div>

      {/* Tabela */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto, SKU, código…" className="pl-8" />
          </div>
          <select value={fPallet} onChange={(e) => setFPallet(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="">Todos os pallets</option>
            {pallets.map((p) => <option key={p.id} value={p.id}>{p.codigo}</option>)}
          </select>
          <Button size="sm" variant="outline" onClick={() => setVerPallets(true)} title="Criar, renomear ou excluir pallets">Pallets</Button>
        </div>

        {/* Tela larga: tabela que cabe sem rolar para o lado (larguras fixas, o nome usa o que sobra). Tela menor: um cartão por produto. */}
        <div>
          <table className="block w-full text-sm xl:table xl:table-fixed">
            <colgroup className="hidden xl:table-column-group">
              <col />
              <col className="w-[60px]" />
              <col className="w-[104px]" />
              <col className="w-[112px]" />
              <col className="w-[98px]" />
              <col className="w-[108px]" />
              <col className="w-[60px]" />
              <col className="w-[132px]" />
            </colgroup>
            <thead className="hidden text-left text-muted-foreground xl:table-header-group">
              <tr className="border-b">
                <th className="py-2 xl:!px-1.5">Produto</th>
                <th className="py-2 xl:!px-1.5 text-right">Qtd.</th>
                <th className="py-2 xl:!px-1.5">Pallet / grade</th>
                <th className="py-2 xl:!px-1.5 text-right">{lote.tipo === "planilha" ? "ML / Planilha" : "Ref. ML"}</th>
                <th className="py-2 xl:!px-1.5 text-right" title="Clique no olho do Custo total para ver e editar">Custo</th>
                <th className="py-2 xl:!px-1.5">Venda unit.</th>
                <th className="py-2 xl:!px-1.5 text-right">Marg.</th>
                <th className="py-2">Situação</th>
              </tr>
            </thead>
            <tbody className="block xl:table-row-group">
              {visiveis.map((i) => (
                <LinhaItem
                  key={i.id}
                  item={i}
                  lote={lote}
                  pallets={pallets}
                  verCusto={verCusto}
                  aberto={aberto === i.id}
                  onAbrir={() => setAberto(aberto === i.id ? null : i.id)}
                  onAtualizar={(p) => atualizarItem(i, p)}
                  onExcluir={() => excluirItem(i)}
                  onDesmembrar={() => setDesmembrar(i)}
                  onAvaria={() => setAvaria(i)}
                  onCompartilhar={() => setCompartilhar(i)}
                  onImprimir={() => imprimirItens([i])}
                  onEditar={() => setEditando(i)}
                  onEscolher={(c) => escolherCandidato(i, c)}
                  onLink={i.link_planilha && extensaoInstalada() && !rodando && (["pendente", "similar", "nao_encontrado", "erro"].includes(i.status) || (i.status === "sucesso" && !i.foto_url)) ? () => void buscarPeloLink(i) : undefined}
                  palletNome={palletNome}
                />
              ))}
            </tbody>
          </table>
          {visiveis.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nenhum produto {itens.length ? "com esse filtro" : "ainda"}.</p>}
        </div>
        <div className="text-xs text-muted-foreground">{visiveis.length} de {itens.length} produtos</div>
      </Card>

      {desmembrar && <DesmembrarDialog item={desmembrar} onClose={() => setDesmembrar(null)} onFeito={() => recarregar(true)} />}
      {editando && <EditarItemDialog item={editando} lote={lote} pallets={pallets} itens={itens} cfg={cfg} onClose={() => setEditando(null)} onSalvo={() => recarregar(true)} />}
      <EtiquetasDialog open={etiquetas != null} onOpenChange={(v) => !v && setEtiquetas(null)} itens={etiquetas ?? SEM_ETIQUETAS} loja={nomeLoja} onImpresso={() => recarregar(true)} />
      {editorPost && <EditorPostDialog lojaId={lote.loja_id} loteId={lote.id} onClose={() => setEditorPost(false)} />}
      {compartilhar && <CompartilharPostDialog lojaId={lote.loja_id} loteId={lote.id} dados={dadosDoItem(compartilhar)} onClose={() => setCompartilhar(null)} />}
      {avaria && <AvariaDialog item={avaria} onClose={() => setAvaria(null)} onFeito={() => recarregar(true)} />}
      {verPallets && <PalletsDialog lote={lote} pallets={pallets} itens={itens} onClose={() => setVerPallets(false)} onSalvo={() => recarregar(true)} />}
      {transferir && <TransferirLoteDialog lote={lote} itens={itens} pallets={pallets} onClose={() => setTransferir(false)} onFeito={() => recarregar(true)} />}
      {conferir && (
        <ConferirLancamentoDialog lista={conferir} onCancelar={() => setConferir(null)}
          onLancar={async (v) => { await executarLancamento(v); setConferir(null); }} />
      )}
      {lote.tipo === "manual" && (
        <InserirProdutoDialog open={inserir} onOpenChange={setInserir} lote={lote} cfg={cfg} pallets={pallets} itens={itens} onInserido={() => recarregar(true)} />
      )}
    </div>
  );
}

const SEM_ETIQUETAS: DadosEtiqueta[] = [];

// ------------------------------------------------------------------ linha
interface LinhaProps {
  item: Item;
  lote: Lote;
  pallets: Pallet[];
  verCusto: boolean;
  aberto: boolean;
  onAbrir: () => void;
  onAtualizar: (p: Partial<Item>) => void;
  onExcluir: () => void;
  onDesmembrar: () => void;
  onAvaria: () => void;
  onCompartilhar: () => void;
  onImprimir: () => void;
  onEditar: () => void;
  onEscolher: (c: Candidato) => void;
  onLink?: () => void;
  palletNome: (id: string | null) => string;
}

/** Botões de ícone da linha (no celular um pouco maiores, para o dedo). */
const ICONE = "size-9 xl:size-[26px] [&_svg]:size-4";
const CELULA = "max-xl:!border-0 max-xl:!bg-transparent max-xl:!p-0 xl:!px-1.5 xl:!py-2";
const BOTAO = "h-8 gap-1 px-1.5 text-xs xl:h-7";
/** Nome da coluna, só no modo cartão (tela menor, sem cabeçalho). */
const Rotulo = ({ children }: { children: ReactNode }) => <div className="text-[11px] text-muted-foreground xl:hidden">{children}</div>;

/** Por que o item ainda não foi para o estoque (null = já está, ou não chegou/avaria total). */
function motivoFora(i: Item): string | null {
  if (i.lancado_produto_id || !(i.ocorrencia == null || i.ocorrencia === "avaria_parcial")) return null;
  const falta: string[] = [];
  if (i.status !== "aprovado") falta.push("aprovar");
  if (!((i.preco_venda ?? 0) > 0)) falta.push("dar preço de venda");
  return falta.length ? `falta ${falta.join(" e ")}` : "pronto, falta clicar em Lançar no estoque";
}

function LinhaItem({ item: i, lote, pallets, verCusto, aberto, onAbrir, onAtualizar, onExcluir, onEscolher, onDesmembrar, onAvaria, onCompartilhar, onImprimir, onEditar, onLink }: LinhaProps) {
  const [venda, setVenda] = useState(i.preco_venda != null ? String(i.preco_venda) : "");
  useEffect(() => setVenda(i.preco_venda != null ? String(i.preco_venda) : ""), [i.preco_venda]);
  const [custoTxt, setCustoTxt] = useState(i.custo_unit != null ? String(i.custo_unit) : "");
  useEffect(() => setCustoTxt(i.custo_unit != null ? String(i.custo_unit) : ""), [i.custo_unit]);
  const m = margem(i.preco_venda, i.custo_unit);
  const temCandidatos = (i.candidatos?.length ?? 0) > 0;
  const riscado = i.ocorrencia === "nao_chegou" || i.ocorrencia === "avaria_total";
  // impressora: verde = todas impressas, amarela = só parte, cinza = nenhuma
  const impressas = i.etiquetas_impressas ?? 0;
  const corImpresso = impressas >= i.quantidade ? "text-success" : impressas > 0 ? "text-amber-500" : "text-muted-foreground";

  return (
    <>
      <tr className={cn("flex flex-wrap items-end gap-x-3 gap-y-1 border-b py-2 align-top xl:table-row xl:py-0", riscado && "opacity-50")}>
        <td className={cn(CELULA, "w-full xl:w-auto")}>
          <div className="flex gap-2">
            {i.foto_url ? <img src={i.foto_url} alt="" className="size-10 shrink-0 rounded bg-white object-contain" /> : <div className="size-10 shrink-0 rounded bg-muted" />}
            <div className="min-w-0 flex-1">
              <div className={cn("line-clamp-2 break-words font-medium leading-snug", riscado && "line-through")} title={i.titulo}>{i.titulo}</div>
              {i.termo && i.termo !== i.titulo && <div className="truncate text-xs text-muted-foreground" title={i.termo}>Termo: {i.termo}</div>}
              {i.tipo_derivado && <span className="text-[11px] rounded bg-warning/20 px-1">{i.tipo_derivado === "desmembrado" ? "Desmembrado" : "Avaria parcial"}</span>}
              <div className="break-words text-xs text-muted-foreground">
                {i.sku}{i.codigo_barras ? ` · ${i.codigo_barras}` : ""}{i.marca ? ` · ${i.marca}` : ""}
              </div>
            </div>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <Button type="button" size="sm" variant="outline" className={BOTAO} title="Editar custo, preços e dados do produto" onClick={onEditar}><Pencil className="size-3.5" /> Editar</Button>
            <Button type="button" size="sm" variant="outline" className={cn(BOTAO, impressas > 0 && corImpresso)} title={`Imprimir etiqueta${impressas > 0 ? ` (${impressas}/${i.quantidade} impressos)` : ""}`} onClick={onImprimir}><Printer className={cn("size-3.5", corImpresso)} /> Etiqueta</Button>
            <Button type="button" size="sm" variant="outline" className={cn(BOTAO, "text-success")} title="Compartilhar (post para WhatsApp)" onClick={onCompartilhar}><Share2 className="size-3.5" /> Compartilhar</Button>
            {onLink && <Button type="button" size="sm" variant="outline" className={cn(BOTAO, "text-primary")} title="Abre o anúncio do link da planilha e traz foto, nome e preço (como no produto avulso)" onClick={onLink}><ExternalLink className="size-3.5" /> Pelo link</Button>}
          </div>
        </td>
        <td className={cn(CELULA, "xl:text-right")}>
          <Rotulo>Qtd.</Rotulo>
          <input type="number" min={1} defaultValue={i.quantidade} onBlur={(e) => { const q = Math.max(1, Number(e.target.value) || 1); if (q !== i.quantidade) onAtualizar({ quantidade: q }); }} className="h-8 w-14 rounded border bg-background px-1 text-right xl:w-full" />
        </td>
        <td className={CELULA}>
          <Rotulo>Pallet / grade</Rotulo>
          <div className="flex gap-1 xl:flex-col">
            <select value={i.pallet_id ?? ""} onChange={(e) => onAtualizar({ pallet_id: e.target.value || null })} className="h-8 max-w-36 rounded border bg-background px-1 text-xs xl:w-full xl:max-w-none">
              <option value="">Sem pallet</option>
              {pallets.map((p) => <option key={p.id} value={p.id}>{p.codigo}</option>)}
            </select>
            <select value={i.grade} onChange={(e) => onAtualizar({ grade: e.target.value })} className="h-8 w-14 rounded border bg-background px-1 text-xs">
              {Array.from(new Set(["A", "B", "C", "D", i.grade])).map((g) => <option key={g}>{g}</option>)}
            </select>
          </div>
        </td>
        <td className={cn(CELULA, "xl:text-right")}>
          <Rotulo>{lote.tipo === "planilha" ? "ML / Planilha" : "Ref. ML"}</Rotulo>
          <div className="whitespace-nowrap">
            {i.preco_ml != null ? (
              i.ml_link ? <a href={i.ml_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-success hover:underline">{fmtBRL(i.preco_ml)} <ExternalLink className="size-3" /></a> : fmtBRL(i.preco_ml)
            ) : "—"}
          </div>
          {lote.tipo === "planilha" && <div className="whitespace-nowrap text-xs text-muted-foreground" title="Valor da planilha">{i.valor_planilha != null ? fmtBRL(i.valor_planilha) : "—"}</div>}
        </td>
        <td className={cn(CELULA, "xl:text-right")}>
          <Rotulo>Custo</Rotulo>
          {verCusto ? (
            <div className="flex w-24 items-center rounded border bg-muted/40 px-1 xl:w-full" title="Custo unitário (clique para editar)">
              <span className="text-xs text-muted-foreground">R$</span>
              <input
                value={custoTxt}
                onChange={(e) => setCustoTxt(e.target.value)}
                onBlur={() => { const v = custoTxt.trim() ? lerNumero(custoTxt) : null; if (v !== i.custo_unit) onAtualizar({ custo_unit: v }); }}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                inputMode="decimal"
                className="h-8 w-full min-w-0 bg-transparent pl-1 text-right outline-none"
              />
            </div>
          ) : "•••"}
        </td>
        <td className={CELULA}>
          <Rotulo>Venda unit.</Rotulo>
          <div className="flex w-28 items-center rounded border bg-muted/40 px-1 xl:w-full">
            <span className="text-xs text-muted-foreground">R$</span>
            <input
              value={venda}
              onChange={(e) => setVenda(e.target.value)}
              onBlur={() => { const v = lerNumero(venda); if (v !== i.preco_venda) onAtualizar({ preco_venda: v }); }}
              className="h-8 w-full min-w-0 bg-transparent pl-1 text-right font-medium outline-none"
            />
          </div>
          {i.preco_ml != null && <div className="text-[11px] text-muted-foreground">sug. {fmtBRL(precoSugerido(i.preco_ml, lote.perc_desconto) ?? 0)}</div>}
          {i.preco_ml == null && i.preco_venda != null && i.preco_venda === precoDaPlanilha(i) && <div className="text-[11px] font-medium text-warning-foreground" title="O Mercado Livre não informou o preço; entrou o valor da planilha">preço da planilha</div>}
        </td>
        <td className={cn(CELULA, "xl:text-right", m != null && m < 0 && "text-destructive")}><Rotulo>Margem</Rotulo>{verCusto && m != null ? `${m}%` : verCusto ? "—" : "•••"}</td>
        <td className={CELULA}>
          <div className="flex flex-col gap-1">
            <span className={cn("w-fit rounded px-1.5 py-0.5 text-xs font-medium", COR_STATUS[i.status])}>
              {STATUS_ITEM_LABEL[i.status]}{i.similaridade != null && i.status !== "aprovado" ? ` ${i.similaridade}%` : ""}
            </span>
            {motivoFora(i) && <span className="w-fit rounded bg-warning/25 px-1.5 py-0.5 text-[11px] font-semibold">⚠️ Fora do estoque: {motivoFora(i)}</span>}
            <select value={i.ocorrencia ?? ""} onChange={(e) => onAtualizar({ ocorrencia: (e.target.value || null) as Ocorrencia | null })} className="h-7 w-fit max-w-full rounded border bg-background px-1 text-xs xl:w-full">
              <option value="">Sem ocorrência</option>
              {Object.entries(OCORRENCIA_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {impressas > 0 && <span className={cn("text-[11px]", corImpresso)}>{impressas}/{i.quantidade} impressos</span>}
            <div className="flex">
              {(i.status === "sucesso" || i.status === "similar") && (
                <Button type="button" size="icon" variant="ghost" className={ICONE} title="Aprovar" onClick={() => onAtualizar({ status: "aprovado" })}><Check /></Button>
              )}
              {temCandidatos && (
                <Button type="button" size="icon" variant="ghost" className={ICONE} title="Ver outras opções" onClick={onAbrir}>{aberto ? <ChevronUp /> : <ChevronDown />}</Button>
              )}
              {i.quantidade > 0 && i.tipo_derivado !== "avaria_parcial" && <Button type="button" size="icon" variant="ghost" className={ICONE} title="Desmembrar (caixa/kit → unidades)" onClick={onDesmembrar}><Scissors /></Button>}
              {i.tipo_derivado !== "avaria_parcial" && <Button type="button" size="icon" variant="ghost" className={ICONE} title="Avaria parcial (separar com preço menor)" onClick={onAvaria}><ShieldAlert /></Button>}
              <Button type="button" size="icon" variant="ghost" className={ICONE} title="Excluir" onClick={onExcluir}><Trash2 className="text-destructive" /></Button>
            </div>
          </div>
        </td>
      </tr>
      {aberto && temCandidatos && (
        <tr className="block border-b bg-muted/30 xl:table-row">
          <td colSpan={8} className="block p-2 xl:table-cell">
            <div className="mb-1 text-xs font-medium text-muted-foreground">SELECIONE O PRODUTO CORRETO</div>
            <div className="grid gap-2 md:grid-cols-3">
              {i.candidatos!.map((c) => (
                <button key={c.id} onClick={() => onEscolher(c)} className={cn("flex gap-2 rounded-md border bg-background p-2 text-left hover:border-primary", c.id === i.ml_id && "border-primary")}>
                  {c.foto ? <img src={c.foto} alt="" className="size-12 rounded bg-white object-contain" /> : <div className="size-12 rounded bg-muted" />}
                  <div className="min-w-0 text-xs">
                    <div className="font-medium leading-snug">{c.titulo}</div>
                    <div className="mt-1 flex gap-2">
                      <b>{c.preco != null ? fmtBRL(c.preco) : "sem preço"}</b>
                      {c.similaridade != null && <Badge variant="secondary">{c.similaridade}%</Badge>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function CampoNumero({ label, valor, onSalvar }: { label: string; valor: number | null; onSalvar: (v: number | null) => void }) {
  const [txt, setTxt] = useState(valor != null ? String(valor) : "");
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <Input value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={() => { const v = txt.trim() ? lerNumero(txt) : null; if (v !== valor) onSalvar(v); }} />
    </div>
  );
}

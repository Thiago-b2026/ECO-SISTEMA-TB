// Aba ESTOQUE da tela Produtos: quanto tem de cada produto e tudo de estoque num lugar só.
//  - Cada produto tem UM botão (Estoque) que abre a janela com Resumo, Histórico, Entrada, Balanço, Transferir, Perda e Inativar;
//  - Transferir vários: marca os produtos (dá para filtrar pelo lote), escolhe a loja e manda numa transferência só;
//  - Botão "Transferências": as que chegaram para confirmar o recebimento (e as enviadas, para cancelar).
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowRightLeft, Boxes, Copy, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2, Search, Send, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useLoja } from "@/lib/loja";
import { usePermissoes } from "@/lib/permissoes";
import { fetchAllRows } from "@/lib/fetch-all";
import { fmtBRL } from "@/lib/format";
import { lerNumero } from "@/lib/precificacao";
import { cn } from "@/lib/utils";
import { cadastroDeOutrosLocais, garantirFicha, passaEstoque, textoOutros, type CadastroDeFora, type EstoqueFora } from "@/lib/cadastro-locais";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Exportar } from "@/components/exportar";
import { EstoqueProdutoDialog, type ProdutoEstoque } from "@/components/estoque-produto-dialog";
import { PaginaTransferencias } from "@/routes/_app.transferencias";
import { RepetidosDialog } from "@/components/repetidos-dialog";
import { MesmoCadastroDialog, ligarAoDestino, parecidosNoDestino, type PerguntaMesmo, type ParecidoDestino } from "@/components/mesmo-cadastro";

interface Linha extends ProdutoEstoque { foto_url: string | null; grade: string; ativo: boolean; lote_id: string | null;
  /** só cadastro: produto de outro local que ainda não tem ficha aqui (estoque 0) */
  outros?: EstoqueFora[] }

const fmtQtd = (n: number) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export function PaginaEstoque() {
  const { role } = useAuth();
  const { filtroLoja, lojas } = useLoja();
  const { podeAcao, pode, podeTela } = usePermissoes();
  const podeEstoque = role === "admin" || role === "gerente" || role === "estoquista";
  // mesmas regras do banco: balanço/perda = perfil de estoque + "Ajustar estoque"; entrada também para quem cadastra produto
  const ajustar = podeEstoque && podeAcao("produtos.ajustar_estoque");
  const podeCadastrar = podeEstoque || (podeTela("pdv.produtos") && pode("produtos", "inserir"));
  const verCusto = podeEstoque && podeAcao("produtos.ver_custo");
  // transferir: perfil de estoque + flag "Transferências" no editor de permissões
  // do Depósito: também a flag "Enviar do Depósito para as lojas"
  const ehDeposito = (id?: string | null) => !!lojas.find((l) => l.id === id)?.deposito;
  const podeTransferirDe = (id?: string | null) => podeEstoque && podeTela("pdv.transferencias") && (!ehDeposito(id) || podeAcao("produtos.enviar_deposito"));
  const podeTransferir = podeTransferirDe(filtroLoja);
  // inativar/reativar: perfil de estoque + flag "Inativar e reativar produto" (o banco confere de novo)
  const podeInativar = podeEstoque && pode("produtos", "editar") && podeAcao("produtos.inativar");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  /** cadastrados em outro local e ainda sem ficha neste: aparecem com estoque 0 */
  const [deFora, setDeFora] = useState<CadastroDeFora[]>([]);
  const [abrindo, setAbrindo] = useState("");
  const [lotes, setLotes] = useState<{ id: string; nome: string }[]>([]);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<"com" | "zerados" | "todos" | "inativos">("com");
  const [filtroLote, setFiltroLote] = useState("");
  const [aberto, setAberto] = useState<Linha | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [transferir, setTransferir] = useState(false);
  const [verTransf, setVerTransf] = useState(false);
  const [verRepetidos, setVerRepetidos] = useState(false);
  const [aReceber, setAReceber] = useState(0);
  // paginação (lembra quantos por página no aparelho)
  const [porPagina, setPorPagina] = useState<number>(() => Number(localStorage.getItem("estoque.porPagina")) || 50);
  const [pagina, setPagina] = useState(1);
  const nomeLoja = (id: string) => lojas.find((l) => l.id === id)?.nome ?? "—";

  async function carregar() {
    try {
      const data = await fetchAllRows<Linha>(() => {
        let q = supabase.from("produtos")
          .select("id, loja_id, titulo, sku, codigo_barras, estoque_atual, preco_venda, custo_unit, unidade, foto_url, grade, ativo, lote_id")
          .order("titulo").order("id");
        if (filtroLoja) q = q.eq("loja_id", filtroLoja);
        return q;
      });
      const fora = filtroLoja ? await cadastroDeOutrosLocais(filtroLoja).catch((e) => { toast.error("Não carreguei o cadastro dos outros locais: " + (e as Error).message); return []; }) : [];
      setDeFora(fora);
      setLinhas(data);
      // local ainda sem estoque (ex.: Depósito novo): mostra o cadastro inteiro em vez de uma lista vazia
      if (fora.length && !data.some((p) => p.ativo && Number(p.estoque_atual) > 0)) setFiltro("todos");
      // nomes dos lotes de onde vieram os produtos (para o filtro "Lote")
      const ids = [...new Set([...data, ...fora].map((p) => p.lote_id).filter(Boolean))] as string[];
      if (ids.length) {
        const { data: ls } = await supabase.from("lotes").select("id, nome, created_at").in("id", ids).order("created_at", { ascending: false });
        setLotes((ls ?? []) as { id: string; nome: string }[]);
      } else setLotes([]);
    } catch {
      setLinhas([]);
    }
    if (filtroLoja) {
      const { count } = await supabase.from("transferencias").select("id", { count: "exact", head: true }).eq("status", "em_transito").eq("loja_destino", filtroLoja);
      setAReceber(count ?? 0);
    } else setAReceber(0);
  }
  useEffect(() => { setFiltro("com"); setDeFora([]); carregar(); setMarcados(new Set()); }, [filtroLoja]);

  /** Produto só de cadastro: cria a ficha deste local (estoque 0) na hora de usar. */
  async function abrir(p: Linha) {
    if (!p.outros) return setAberto(p);
    if (!filtroLoja || abrindo) return;
    if (!podeCadastrar) return void toast.info(`${textoOutros(p.outros)}. Peça uma transferência ou fale com o estoque.`);
    setAbrindo(p.id);
    try {
      const id = await garantirFicha(p.id, filtroLoja);
      const { data, error } = await supabase.from("produtos").select("*").eq("id", id).single();
      if (error) throw error;
      setAberto(data as Linha);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setAbrindo(""); }
  }

  const todos = useMemo<Linha[]>(() => [
    ...(linhas ?? []),
    ...deFora.map((d) => ({ ...d, loja_id: filtroLoja ?? "", custo_unit: null, estoque_atual: 0, ativo: true, lote_id: d.lote_id ?? null })),
  ].sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR")), [linhas, deFora, filtroLoja]);

  const visiveis = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return todos.filter((p) => {
      const q = Number(p.estoque_atual);
      if (p.ativo === (filtro === "inativos")) return false;
      // lote de outro local escolhido no filtro: mostra os produtos dele mesmo com estoque 0 aqui
      if (!passaEstoque(q, filtro === "com" && !(filtroLote && p.outros), busca)) return false;
      if (filtro === "zerados" && q > 0) return false;
      if (filtroLote && p.lote_id !== filtroLote) return false;
      return !t || p.titulo.toLowerCase().includes(t) || p.sku.toLowerCase().includes(t) || (p.codigo_barras ?? "").includes(t);
    });
  }, [todos, busca, filtro, filtroLote]);

  // mudou a busca, o filtro ou a loja: volta para a página 1
  useEffect(() => { setPagina(1); }, [busca, filtro, filtroLote, filtroLoja, porPagina]);
  const totalPaginas = Math.max(1, Math.ceil(visiveis.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const daPagina = visiveis.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina);
  const irPara = (n: number) => { setPagina(Math.min(Math.max(1, n), totalPaginas)); document.querySelector("main")?.scrollIntoView({ behavior: "smooth" }); };

  const ativos = (linhas ?? []).filter((p) => p.ativo);
  const comEstoque = ativos.filter((p) => Number(p.estoque_atual) > 0);
  const unidades = comEstoque.reduce((s, p) => s + Number(p.estoque_atual), 0);
  const valorVenda = comEstoque.reduce((s, p) => s + Number(p.estoque_atual) * Number(p.preco_venda), 0);
  const valorCusto = comEstoque.reduce((s, p) => s + Number(p.estoque_atual) * Number(p.custo_unit ?? 0), 0);
  const zerados = ativos.length - comEstoque.length;

  // marcar para transferir: só produto com estoque e de UMA loja (a loja atual)
  const podeMarcar = podeTransferir && !!filtroLoja;
  const marcaveis = visiveis.filter((p) => p.ativo && Number(p.estoque_atual) > 0);
  const todosMarcados = marcaveis.length > 0 && marcaveis.every((p) => marcados.has(p.id));
  const alternar = (id: string) => setMarcados((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selecionados = (linhas ?? []).filter((p) => marcados.has(p.id));

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold">Estoque</h2>
          <p className="text-sm text-muted-foreground">O cadastro aparece em todos os locais; o estoque de cada um só muda com entrada ou transferência. Produto de lote entra pelo botão "Lançar no estoque" dentro do lote.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {podeEstoque && (
            <Button variant="outline" onClick={() => (filtroLoja ? setVerRepetidos(true) : toast.info("Escolha a loja em \"Loja atual\" no menu."))}
              title="Cadastros que parecem o mesmo produto escrito diferente: juntar ou marcar que são diferentes"><Copy /> Possíveis repetidos</Button>
          )}
          {podeTransferir && (
            <Button variant="outline" onClick={() => setVerTransf(true)}>
              <ArrowRightLeft /> Transferências
              {aReceber > 0 && <span className="rounded-full bg-warning px-1.5 text-xs font-bold text-warning-foreground">{aReceber} a receber</span>}
            </Button>
          )}
          <Exportar titulo="Estoque" subtitulo={filtroLoja ? nomeLoja(filtroLoja) : "Todas as lojas"}
            colunas={[{ titulo: "SKU" }, { titulo: "Produto" }, { titulo: "Loja" }, { titulo: "Estoque", numero: true }, { titulo: "Preço (R$)", numero: true }, { titulo: "Valor em venda (R$)", numero: true }]}
            linhas={() => visiveis.map((p) => [p.sku, p.titulo, nomeLoja(p.loja_id), Number(p.estoque_atual), Number(p.preco_venda), Math.max(0, Number(p.estoque_atual)) * Number(p.preco_venda)])} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4"><div className="text-sm text-muted-foreground">Produtos com estoque</div><div className="text-2xl font-bold">{comEstoque.length}</div><div className="text-xs text-muted-foreground">{zerados} zerados</div></Card>
        <Card className="p-4"><div className="text-sm text-muted-foreground">Unidades</div><div className="text-2xl font-bold">{fmtQtd(unidades)}</div></Card>
        <Card className="p-4"><div className="text-sm text-muted-foreground">Valor em venda</div><div className="text-2xl font-bold text-success">{fmtBRL(valorVenda)}</div></Card>
        <Card className="p-4"><div className="text-sm text-muted-foreground">Valor de custo</div><div className="text-2xl font-bold">{verCusto ? fmtBRL(valorCusto) : "•••••"}</div></Card>
      </div>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, SKU ou código de barras…" className="pl-8" />
          </div>
          {lotes.length > 0 && (
            <select value={filtroLote} onChange={(e) => setFiltroLote(e.target.value)} className="h-9 max-w-56 rounded-md border bg-background px-2 text-sm" title="Mostrar só os produtos de um lote">
              <option value="">Todos os lotes</option>
              {lotes.map((l) => <option key={l.id} value={l.id}>Lote: {l.nome}</option>)}
            </select>
          )}
          <div className="inline-flex rounded-md border p-0.5">
            {([["com", "Com estoque"], ["zerados", "Zerados"], ["todos", "Todos"], ["inativos", "Inativos"]] as const).map(([id, nome]) => (
              <button key={id} onClick={() => setFiltro(id)} className={cn("rounded px-2.5 py-1 text-xs font-semibold", filtro === id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>{nome}</button>
            ))}
          </div>
        </div>

        {/* barra da seleção para transferir */}
        {podeTransferir && !filtroLoja && <p className="text-xs text-muted-foreground">Para transferir, escolha a loja de origem em "Loja atual" no menu.</p>}
        {podeMarcar && marcados.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border-2 border-primary bg-primary/10 p-2 text-sm">
            <b>{marcados.size} produto(s) marcado(s)</b>
            <Button size="sm" onClick={() => setTransferir(true)}><ArrowRightLeft /> {ehDeposito(filtroLoja) ? "Enviar marcados para a loja" : "Transferir marcados"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setMarcados(new Set())}><X /> Desmarcar</Button>
          </div>
        )}

        {linhas == null ? <Loader2 className="animate-spin text-muted-foreground" /> : (
          <div>
            {/* Lista que se ajusta à largura (sem cortar nada em tela estreita) */}
            <div className="flex items-center gap-3 border-b pb-2 text-xs font-semibold text-muted-foreground">
              {podeMarcar && (
                <input type="checkbox" className="size-4 accent-primary" checked={todosMarcados} title="Marcar todos os produtos com estoque deste filtro"
                  onChange={(e) => setMarcados((s) => { const n = new Set(s); marcaveis.forEach((p) => (e.target.checked ? n.add(p.id) : n.delete(p.id))); return n; })} />
              )}
              <div className="flex-1">PRODUTO</div>
              <div className="hidden w-20 text-right md:block">ESTOQUE</div>
              <div className="hidden w-24 text-right md:block">PREÇO</div>
              <div className="hidden w-28 text-right md:block">VALOR EM VENDA</div>
              <div className="hidden w-10 md:block" />
            </div>
            <ul className="divide-y">
              {daPagina.map((p) => {
                const q = Number(p.estoque_atual);
                return (
                  <li key={p.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 py-2", marcados.has(p.id) && "bg-primary/5")}>
                    {podeMarcar && (
                      <input type="checkbox" className="size-4 accent-primary" disabled={q <= 0 || !p.ativo} checked={marcados.has(p.id)} onChange={() => alternar(p.id)}
                        title={q <= 0 ? "Sem estoque para transferir" : "Marcar para transferir"} />
                    )}
                    <button type="button" onClick={() => abrir(p)} title="Abrir o estoque deste produto"
                      className="flex min-w-0 flex-1 basis-56 gap-2 rounded text-left hover:bg-muted/60">
                      {p.foto_url ? <img src={p.foto_url} alt="" className="size-10 shrink-0 rounded bg-white object-contain" /> : <div className="size-10 shrink-0 rounded bg-muted" />}
                      <div className="min-w-0">
                        <div className="font-medium leading-snug">{p.titulo}</div>
                        <div className="text-xs text-muted-foreground">{p.sku}{p.codigo_barras ? ` · ${p.codigo_barras}` : ""} · grade {p.grade}{!filtroLoja ? ` · ${nomeLoja(p.loja_id)}` : ""}</div>
                        {p.outros && <div className="text-xs font-medium text-primary">{textoOutros(p.outros)}</div>}
                      </div>
                    </button>
                    <div className="ml-auto flex items-center gap-3 text-sm">
                      <div className={cn("w-20 text-right text-lg font-bold", q <= 0 && "text-destructive")}><span className="mr-1 text-xs font-normal text-muted-foreground md:hidden">estoque</span>{fmtQtd(q)}</div>
                      <div className="w-24 text-right whitespace-nowrap">{fmtBRL(Number(p.preco_venda))}</div>
                      <div className="hidden w-28 text-right whitespace-nowrap text-muted-foreground sm:block">{fmtBRL(Math.max(0, q) * Number(p.preco_venda))}</div>
                      <Button size="icon" variant="outline" className="size-9" title="Estoque: histórico, entrada, balanço, perda e transferir" disabled={abrindo === p.id} onClick={() => abrir(p)}>{abrindo === p.id ? <Loader2 className="animate-spin" /> : <Boxes />}</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            {visiveis.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground">
                  Mostrando <b className="text-foreground">{(paginaAtual - 1) * porPagina + 1}–{Math.min(paginaAtual * porPagina, visiveis.length)}</b> de <b className="text-foreground">{visiveis.length}</b>
                  <select value={porPagina} onChange={(e) => { setPorPagina(Number(e.target.value)); localStorage.setItem("estoque.porPagina", e.target.value); }}
                    className="h-8 rounded-md border bg-background px-1 text-sm" title="Produtos por página">
                    {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} por página</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="outline" className="size-8" disabled={paginaAtual <= 1} onClick={() => irPara(1)} title="Primeira página"><ChevronsLeft /></Button>
                  <Button size="icon" variant="outline" className="size-8" disabled={paginaAtual <= 1} onClick={() => irPara(paginaAtual - 1)} title="Página anterior"><ChevronLeft /></Button>
                  <span className="px-1">Página</span>
                  <select value={paginaAtual} onChange={(e) => irPara(Number(e.target.value))} className="h-8 rounded-md border bg-background px-1 text-sm">
                    {Array.from({ length: totalPaginas }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                  </select>
                  <span className="px-1">de {totalPaginas}</span>
                  <Button size="icon" variant="outline" className="size-8" disabled={paginaAtual >= totalPaginas} onClick={() => irPara(paginaAtual + 1)} title="Próxima página"><ChevronRight /></Button>
                  <Button size="icon" variant="outline" className="size-8" disabled={paginaAtual >= totalPaginas} onClick={() => irPara(totalPaginas)} title="Última página"><ChevronsRight /></Button>
                </div>
              </div>
            )}
            {visiveis.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nenhum produto.</p>}
          </div>
        )}
      </Card>

      {aberto && (
        <EstoqueProdutoDialog key={aberto.id} produto={aberto}
          podeAjustar={ajustar} podeEntrada={ajustar || podeCadastrar} podeTransferir={podeTransferirDe(aberto.loja_id)} podeInativar={podeInativar} verCusto={verCusto}
          onClose={() => setAberto(null)} onFeito={carregar} />
      )}
      {transferir && filtroLoja && (
        <TransferirMarcadosDialog origem={filtroLoja} nomeOrigem={nomeLoja(filtroLoja)} deposito={ehDeposito(filtroLoja)} produtos={selecionados}
          onClose={() => setTransferir(false)} onFeito={() => { setMarcados(new Set()); carregar(); }} />
      )}
      {verRepetidos && filtroLoja && (
        <RepetidosDialog lojaId={filtroLoja} nomeLoja={nomeLoja(filtroLoja)} podeJuntar={podeInativar && ajustar}
          onClose={() => setVerRepetidos(false)} onFeito={carregar} />
      )}
      <Dialog open={verTransf} onOpenChange={(v) => { setVerTransf(v); if (!v) carregar(); }}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Transferências entre lojas</DialogTitle>
            <DialogDescription>As que chegaram para esta loja: confirme o recebimento para o estoque entrar. Para enviar, marque os produtos na lista do Estoque.</DialogDescription>
          </DialogHeader>
          {verTransf && <PaginaTransferencias somenteLista />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Transferir vários produtos de uma vez para outra loja (uma transferência só, com todos os itens). */
function TransferirMarcadosDialog({ origem, nomeOrigem, deposito = false, produtos, onClose, onFeito }: {
  deposito?: boolean;
  origem: string; nomeOrigem: string; produtos: Linha[]; onClose: () => void; onFeito: () => void;
}) {
  const [destinos, setDestinos] = useState<{ id: string; nome: string }[]>([]);
  const [destino, setDestino] = useState("");
  const [qtds, setQtds] = useState<Record<string, string>>(() => Object.fromEntries(produtos.map((p) => [p.id, String(Number(p.estoque_atual))])));
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [pergunta, setPergunta] = useState<PerguntaMesmo | null>(null);
  useEffect(() => {
    supabase.rpc("lojas_ativas").then(({ data }) => setDestinos(((data ?? []) as { id: string; nome: string }[]).filter((l) => l.id !== origem)));
  }, [origem]);

  const itens = produtos.map((p) => ({ p, q: lerNumero(qtds[p.id] ?? "") ?? 0 }));
  const invalidos = itens.filter((i) => i.q <= 0 || i.q > Number(i.p.estoque_atual));
  const totalUn = itens.reduce((s, i) => s + Math.max(0, i.q), 0);

  async function enviar() {
    if (!destino) return toast.error("Escolha a loja de destino.");
    if (invalidos.length) return toast.error(`Confira a quantidade de "${invalidos[0].p.titulo}" (máximo ${fmtQtd(Number(invalidos[0].p.estoque_atual))}).`);
    setEnviando(true);
    const lista = await parecidosNoDestino(destino, itens.map((i) => i.p.id));
    setEnviando(false);
    if (lista.length) {
      return setPergunta({ lista, nomeDestino: destinos.find((d) => d.id === destino)?.nome ?? "A loja", titulos: Object.fromEntries(produtos.map((p) => [p.id, p.titulo])) });
    }
    await enviarDeVez([]);
  }

  async function enviarDeVez(ligar: ParecidoDestino[]) {
    setEnviando(true);
    const erroLigar = await ligarAoDestino(ligar);
    if (erroLigar) { setEnviando(false); return toast.error(erroLigar); }
    setPergunta(null);
    const { data, error } = await supabase.rpc("enviar_transferencia", {
      _origem: origem, _destino: destino, _itens: itens.map((i) => ({ produto_id: i.p.id, quantidade: i.q })), _obs: obs,
    });
    setEnviando(false);
    if (error) return toast.error(error.message);
    toast.success(`Transferência nº ${data} enviada: ${itens.length} produto(s), ${fmtQtd(totalUn)} unidade(s). Entra na outra loja quando confirmarem o recebimento.`);
    onFeito();
    onClose();
  }

  return (
    <>
    {pergunta && <MesmoCadastroDialog pergunta={pergunta} onCancelar={() => setPergunta(null)} onConfirmar={enviarDeVez} />}
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{deposito ? `Enviar ${produtos.length} produto(s) do Depósito para a loja` : `Transferir ${produtos.length} produto(s)`}</DialogTitle>
          <DialogDescription>Sai do estoque de {nomeOrigem} agora e entra na loja de destino quando ela confirmar o recebimento.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="pb-2 font-semibold">{nomeOrigem}</div>
            <ArrowRight className="mb-2.5 size-4" />
            <div className="flex-1">
              <Label>Para a loja</Label>
              <select value={destino} onChange={(e) => setDestino(e.target.value)} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Escolha…</option>
                {destinos.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
              </select>
            </div>
          </div>
          <div className="max-h-[45vh] divide-y overflow-y-auto rounded-md border">
            {itens.map(({ p, q }) => {
              const erro = q <= 0 || q > Number(p.estoque_atual);
              return (
                <div key={p.id} className="flex items-center gap-2 p-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{p.titulo}</div>
                    <div className="text-xs text-muted-foreground">{p.sku} · tem {fmtQtd(Number(p.estoque_atual))}</div>
                  </div>
                  <Input value={qtds[p.id]} onChange={(e) => setQtds((x) => ({ ...x, [p.id]: e.target.value }))} inputMode="decimal"
                    className={cn("h-9 w-20 text-right font-semibold", erro && "border-destructive")} title="Quantidade a transferir" />
                </div>
              );
            })}
          </div>
          <div><Label>Observação (opcional)</Label><Input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: levado no carro da loja" /></div>
          <Button onClick={enviar} disabled={enviando || !destino || invalidos.length > 0} className="h-11 w-full">
            {enviando ? <Loader2 className="animate-spin" /> : <Send />} Enviar transferência ({fmtQtd(totalUn)} un.)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}

// Janela "Estoque" do produto: tudo de estoque num lugar só.
//  - Resumo: quanto tem, valor, o mesmo produto nos outros locais (mesmo cadastro único), as últimas movimentações e Inativar (só com estoque zerado);
//  - Histórico: TODAS as movimentações, com quem fez e o estoque depois de cada uma;
//  - Entrada: chegou mercadoria (ou devolução de cliente) → soma;
//  - Balanço: contou na prateleira → informa o número certo e o sistema acerta a diferença (para mais ou para menos);
//  - Perda: avaria, furto, vencido → tira;
//  - Transferir: manda para outra loja (sai daqui na hora; entra lá quando a loja de destino confirmar o recebimento).
// Toda mudança passa pelo banco (movimentar_estoque / balanco_estoque / enviar_transferencia → stock_movements). Nunca altera o número direto.
import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, ArrowRightLeft, ClipboardCheck, Eye, EyeOff, History, Loader2, PackageMinus, Boxes } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useLoja } from "@/lib/loja";
import { fmtBRL, fmtDate } from "@/lib/format";
import { lerNumero } from "@/lib/precificacao";
import { cn } from "@/lib/utils";
import { fetchAllRows } from "@/lib/fetch-all";
import { FILTROS_MOV, comSaldo, filtrarMov, totaisMov, type FiltroMov, type Movimento, type MovimentoComSaldo } from "@/lib/historico-estoque";
import { Exportar } from "@/components/exportar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MesmoCadastroDialog, ligarAoDestino, parecidosNoDestino, type PerguntaMesmo, type ParecidoDestino } from "@/components/mesmo-cadastro";

export interface ProdutoEstoque {
  id: string;
  loja_id: string;
  titulo: string;
  sku: string;
  codigo_barras: string | null;
  estoque_atual: number;
  preco_venda: number;
  custo_unit: number | null;
  unidade?: string | null;
  ativo?: boolean;
}

export type AbaEstoque = "resumo" | "historico" | "entrada" | "balanco" | "perda" | "transferir";

export const TIPO_MOV: Record<string, string> = {
  entrada: "Entrada", venda: "Venda", ajuste: "Balanço / ajuste", perda: "Perda", devolucao: "Devolução",
  cancelamento_venda: "Cancelamento de venda", transferencia_saida: "Transferência (saída)", transferencia_entrada: "Transferência (entrada)",
};

interface OutraLoja { id: string; loja_id: string; estoque_atual: number; ativo?: boolean }

/** aceita "−" do teclado do celular e espaço */
const ler = (v: string) => lerNumero(v.replace(/[−–—]/g, "-").replace(/\s/g, ""));
const fmtQtd = (n: number) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const quem = (m: Movimento, nomes: Map<string, string>) => (m.user_id ? nomes.get(m.user_id) ?? "—" : "Sistema");

function ListaMov({ movs, nomes, alto = false }: { movs: MovimentoComSaldo[] | null; nomes: Map<string, string>; alto?: boolean }) {
  if (movs == null) return <Loader2 className="animate-spin text-muted-foreground" />;
  if (movs.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma movimentação.</p>;
  return (
    <ul className={cn("divide-y overflow-y-auto rounded-md border text-sm", alto ? "max-h-[50vh]" : "max-h-64")}>
      {movs.map((m) => (
        <li key={m.id} className="flex justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <div className="font-medium">{TIPO_MOV[m.tipo] ?? m.tipo}</div>
            <div className="text-xs text-muted-foreground">{fmtDate(m.created_at)} · {quem(m, nomes)}{m.motivo ? ` · ${m.motivo}` : ""}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className={cn("font-semibold", m.quantidade > 0 ? "text-success" : "text-destructive")}>{m.quantidade > 0 ? "+" : ""}{fmtQtd(m.quantidade)}</div>
            <div className="text-xs text-muted-foreground">ficou {fmtQtd(m.saldo)}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function EstoqueProdutoDialog({ produto, abaInicial = "resumo", podeAjustar, podeEntrada, podeTransferir, podeInativar = false, verCusto, onClose, onFeito }: {
  produto: ProdutoEstoque;
  abaInicial?: AbaEstoque;
  /** balanço e perda (perfil de estoque + ação "Ajustar estoque") */
  podeAjustar: boolean;
  /** entrada (quem ajusta, ou quem pode cadastrar produto) */
  podeEntrada: boolean;
  /** transferir para outra loja (perfil de estoque) */
  podeTransferir: boolean;
  /** inativar/reativar (perfil de estoque + ação "Inativar e reativar produto") */
  podeInativar?: boolean;
  verCusto: boolean;
  onClose: () => void;
  onFeito: () => void;
}) {
  const { lojas } = useLoja();
  const [atual, setAtual] = useState(Number(produto.estoque_atual));
  const ativo = produto.ativo !== false;
  const un = produto.unidade && produto.unidade !== "UN" ? ` ${produto.unidade}` : "";
  const [aba, setAba] = useState<AbaEstoque>(abaInicial);
  const [brutos, setBrutos] = useState<Movimento[] | null>(null);
  const [nomes, setNomes] = useState<Map<string, string>>(new Map());
  const [filtroMov, setFiltroMov] = useState<FiltroMov>("todos");
  const [outras, setOutras] = useState<OutraLoja[]>([]);
  const [todasLojas, setTodasLojas] = useState<{ id: string; nome: string }[]>([]);
  const nomeLoja = (id: string) => todasLojas.find((l) => l.id === id)?.nome ?? lojas.find((l) => l.id === id)?.nome ?? "—";

  // formulário
  const [qtd, setQtd] = useState("1");
  const [contado, setContado] = useState(String(atual));
  const [devolucao, setDevolucao] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [destino, setDestino] = useState("");
  const [pergunta, setPergunta] = useState<PerguntaMesmo | null>(null);
  const [salvando, setSalvando] = useState(false);

  /** lê o estoque de agora (pode ter vendido desde que a lista abriu) e TODAS as movimentações */
  async function lerHistorico() {
    try {
      const { data: p } = await supabase.from("produtos").select("estoque_atual").eq("id", produto.id).maybeSingle();
      if (p) { setAtual(Number(p.estoque_atual)); setContado(String(Number(p.estoque_atual))); }
      const ms = await fetchAllRows<Movimento>(() => supabase.from("stock_movements").select("id, tipo, quantidade, motivo, created_at, user_id")
        .eq("produto_id", produto.id).order("created_at", { ascending: false }).order("id"));
      setBrutos(ms);
      const ids = [...new Set(ms.map((m) => m.user_id).filter(Boolean))] as string[];
      if (ids.length) {
        const { data } = await supabase.from("profiles").select("id, nome").in("id", ids);
        setNomes(new Map(((data ?? []) as { id: string; nome: string }[]).map((x) => [x.id, x.nome])));
      }
    } catch (e) {
      toast.error("Não foi possível ler o histórico: " + (e as Error).message);
      setBrutos([]);
    }
  }
  const movs = useMemo(() => (brutos ? comSaldo(brutos, atual) : null), [brutos, atual]);
  const movsFiltrados = filtrarMov(movs ?? [], filtroMov);
  const totais = totaisMov(movsFiltrados);

  useEffect(() => {
    void lerHistorico();
    supabase.rpc("lojas_ativas").then(({ data }) => setTodasLojas((data ?? []) as { id: string; nome: string }[]));
    // o mesmo produto nos outros locais (Depósito e lojas): as fichas do mesmo cadastro único
    (async () => {
      const { data: eu } = await supabase.from("produtos").select("catalogo_id").eq("id", produto.id).maybeSingle();
      const cat = (eu as { catalogo_id?: string } | null)?.catalogo_id;
      if (!cat) return setOutras([]);
      const { data } = await supabase.from("produtos").select("id, loja_id, estoque_atual, ativo").eq("catalogo_id", cat).neq("id", produto.id);
      setOutras((data ?? []) as OutraLoja[]);
    })();
  }, [produto.id]);

  // mudou de aba: limpa o formulário
  useEffect(() => { setQtd("1"); setContado(String(atual)); setMotivo(""); setDevolucao(false); }, [aba]);

  const q = ler(qtd) ?? 0;
  const novoContado = ler(contado);
  const diferenca = novoContado != null ? Math.round((novoContado - atual) * 1000) / 1000 : null;
  const previa = aba === "balanco" ? novoContado
    : aba === "entrada" ? atual + Math.abs(q)
    : aba === "perda" || aba === "transferir" ? atual - Math.abs(q)
    : null;
  const destinos = todasLojas.filter((l) => l.id !== produto.loja_id);

  async function mudarAtivo() {
    if (ativo && !window.confirm(`Inativar "${produto.titulo}"? Ele some do PDV, mas o histórico continua guardado.`)) return;
    setSalvando(true);
    const { data, error } = await supabase.from("produtos").update({ ativo: !ativo }).eq("id", produto.id).select("id");
    setSalvando(false);
    if (error) { toast.error(error.message); void lerHistorico(); return; }
    if (!data?.length) return toast.error("Sem permissão para inativar ou reativar produto.");
    toast.success(ativo ? "Produto inativado." : "Produto reativado.");
    onFeito(); onClose();
  }

  async function transferirDeVez(ligar: ParecidoDestino[]) {
    setSalvando(true);
    const erroLigar = await ligarAoDestino(ligar);
    if (erroLigar) { setSalvando(false); return toast.error(erroLigar); }
    setPergunta(null);
    const { data, error } = await supabase.rpc("enviar_transferencia", {
      _origem: produto.loja_id, _destino: destino, _itens: [{ produto_id: produto.id, quantidade: q }], _obs: motivo,
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Transferência nº ${data} enviada para ${nomeLoja(destino)}. Lá entra quando confirmarem o recebimento (Produtos → Transferências).`);
    onFeito(); onClose();
  }

  async function confirmar() {
    if (aba === "transferir") {
      if (!destino) return toast.error("Escolha a loja de destino.");
      if (!q || q <= 0 || q > atual) return toast.error(`Informe a quantidade (máximo ${fmtQtd(atual)}).`);
      setSalvando(true);
      const lista = await parecidosNoDestino(destino, [produto.id]);
      setSalvando(false);
      if (lista.length) return setPergunta({ lista, nomeDestino: nomeLoja(destino), titulos: { [produto.id]: produto.titulo } });
      return transferirDeVez([]);
    }
    let tipo: "entrada" | "devolucao" | "perda";
    let quantidade: number;
    if (aba === "balanco") {
      if (novoContado == null || novoContado < 0) return toast.error("Informe a quantidade contada (0 ou mais).");
      if (!diferenca) return toast.info("O estoque já está nessa quantidade. Nada para acertar.");
      setSalvando(true);
      // o banco calcula a diferença e recusa se o estoque mudou enquanto contava
      const { error } = await supabase.rpc("balanco_estoque", { _produto_id: produto.id, _contado: novoContado, _esperado: atual, _motivo: motivo });
      setSalvando(false);
      if (error) { toast.error(error.message); void lerHistorico(); return; }
      toast.success(`Balanço feito. Estoque agora: ${fmtQtd(novoContado)}${un}`);
      onFeito();
      // zerou: fica na janela para poder inativar
      if (novoContado === 0 && podeInativar && ativo) { setAba("resumo"); void lerHistorico(); } else onClose();
      return;
    } else {
      if (!q || q <= 0) return toast.error("Informe a quantidade (maior que zero).");
      tipo = aba === "entrada" ? (devolucao ? "devolucao" : "entrada") : "perda";
      quantidade = q;
    }
    if (tipo === "perda" && !motivo.trim()) return toast.error("Informe o motivo da perda.");
    setSalvando(true);
    const { data, error } = await supabase.rpc("movimentar_estoque", { _produto_id: produto.id, _tipo: tipo, _quantidade: quantidade, _motivo: motivo.trim() });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Estoque agora: ${fmtQtd(Number(data))}${un}`);
    onFeito(); onClose();
  }

  const ABAS: { id: AbaEstoque; nome: string; icone: typeof Boxes; ok: boolean }[] = [
    { id: "resumo", nome: "Resumo", icone: Boxes, ok: true },
    { id: "historico", nome: "Histórico", icone: History, ok: true },
    { id: "entrada", nome: "Entrada", icone: ArrowDownToLine, ok: podeEntrada && ativo },
    { id: "balanco", nome: "Balanço", icone: ClipboardCheck, ok: podeAjustar },
    { id: "transferir", nome: lojas.find((l) => l.id === produto.loja_id)?.deposito ? "Enviar p/ loja" : "Transferir", icone: ArrowRightLeft, ok: podeTransferir && ativo && atual > 0 },
    { id: "perda", nome: "Perda", icone: PackageMinus, ok: podeAjustar && ativo },
  ];

  return (
    <>
    {pergunta && <MesmoCadastroDialog pergunta={pergunta} onCancelar={() => setPergunta(null)} onConfirmar={transferirDeVez} />}
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Estoque</DialogTitle>
          <DialogDescription>{produto.titulo} · {produto.sku} · {nomeLoja(produto.loja_id)}{!ativo && " · INATIVO"}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-1 sm:grid-flow-col sm:grid-cols-none sm:auto-cols-fr rounded-md border p-0.5">
          {ABAS.filter((a) => a.ok).map((a) => (
            <button key={a.id} type="button" onClick={() => setAba(a.id)}
              className={cn("flex items-center justify-center gap-1 rounded px-1 py-1.5 text-xs font-semibold sm:text-sm", aba === a.id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
              <a.icone className="size-4" /> {a.nome}
            </button>
          ))}
        </div>

        {aba === "resumo" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Em estoque</div>
                <div className={cn("text-2xl font-bold", atual <= 0 && "text-destructive")}>{fmtQtd(atual)}{un}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Valor em venda</div>
                <div className="text-lg font-bold">{fmtBRL(Math.max(atual, 0) * Number(produto.preco_venda))}</div>
              </div>
              <div className="rounded-md border p-3">
                <div className="text-xs text-muted-foreground">Valor de custo</div>
                <div className="text-lg font-bold">{verCusto && produto.custo_unit != null ? fmtBRL(Math.max(atual, 0) * Number(produto.custo_unit)) : "•••"}</div>
              </div>
            </div>
            {outras.length > 0 && (
              <div className="rounded-md bg-muted/40 p-2 text-sm">
                <div className="text-xs font-semibold text-muted-foreground">NOS OUTROS LOCAIS (mesmo cadastro)</div>
                {outras.map((o) => <div key={o.id} className="flex justify-between"><span>{nomeLoja(o.loja_id)}{o.ativo === false && " (inativo)"}</span><b>{fmtQtd(Number(o.estoque_atual))}{un}</b></div>)}
              </div>
            )}
            <div>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">ÚLTIMAS MOVIMENTAÇÕES</span>
                {(movs?.length ?? 0) > 5 && <button type="button" onClick={() => setAba("historico")} className="text-xs font-semibold text-primary hover:underline">Ver todas ({movs!.length})</button>}
              </div>
              <ListaMov movs={movs?.slice(0, 5) ?? null} nomes={nomes} />
            </div>
            {podeInativar && (
              <div className={cn("flex flex-wrap items-center justify-between gap-2 rounded-md border p-3", ativo && atual === 0 && "border-warning bg-warning/10")}>
                <div className="min-w-0 flex-1 basis-56 text-sm">
                  <b>{ativo ? "Inativar produto" : "Este produto está inativo"}</b>
                  <p className="text-xs text-muted-foreground">
                    {!ativo ? "Não aparece no PDV. O histórico continua guardado."
                      : atual !== 0 ? `Só com estoque zerado. Ainda tem ${fmtQtd(atual)}${un}: faça o balanço antes.`
                      : "Some do PDV e da lista, mas o histórico continua guardado."}
                  </p>
                </div>
                {ativo && atual !== 0
                  ? (podeAjustar && <Button size="sm" variant="outline" onClick={() => setAba("balanco")}><ClipboardCheck /> Fazer balanço</Button>)
                  : <Button size="sm" variant={ativo ? "destructive" : "default"} disabled={salvando} onClick={mudarAtivo}>{ativo ? <><EyeOff /> Inativar</> : <><Eye /> Reativar</>}</Button>}
              </div>
            )}
          </div>
        ) : aba === "historico" ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1">
                {FILTROS_MOV.map((f) => (
                  <button key={f.id} type="button" onClick={() => setFiltroMov(f.id)}
                    className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold", filtroMov === f.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{f.nome}</button>
                ))}
              </div>
              <Exportar titulo="Histórico de estoque" subtitulo={`${produto.sku} ${produto.titulo}`}
                colunas={[{ titulo: "Data" }, { titulo: "Movimentação" }, { titulo: "Motivo" }, { titulo: "Quem fez" }, { titulo: "Quantidade", numero: true }, { titulo: "Estoque depois", numero: true }]}
                linhas={() => movsFiltrados.map((m) => [fmtDate(m.created_at), TIPO_MOV[m.tipo] ?? m.tipo, m.motivo ?? "", quem(m, nomes), m.quantidade, m.saldo])} />
            </div>
            {movs != null && <p className="text-sm text-muted-foreground">{movsFiltrados.length} movimentação(ões) · entrou <b className="text-success">{fmtQtd(totais.entrou)}</b> · saiu <b className="text-destructive">{fmtQtd(totais.saiu)}</b> · em estoque <b className="text-foreground">{fmtQtd(atual)}{un}</b></p>}
            <ListaMov movs={movs == null ? null : movsFiltrados} nomes={nomes} alto />
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {aba === "entrada" && "Chegou mercadoria deste produto: informe quantas unidades. O número é SOMADO ao estoque."}
              {aba === "balanco" && "Conte o que tem de verdade na loja e informe o número. O sistema acerta a diferença, para mais ou para menos, e guarda no histórico."}
              {aba === "perda" && "Produto que não vai mais ser vendido (avaria, furto, vencido): a quantidade SAI do estoque."}
              {aba === "transferir" && "Manda para outra loja: sai deste estoque agora e entra lá quando a loja de destino confirmar o recebimento (Produtos → Transferências)."}
            </p>
            {aba === "entrada" && (
              <div className="inline-flex rounded-md border p-0.5 text-xs">
                <button type="button" onClick={() => setDevolucao(false)} className={cn("rounded px-2.5 py-1 font-semibold", !devolucao ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>Nova mercadoria</button>
                <button type="button" onClick={() => setDevolucao(true)} className={cn("rounded px-2.5 py-1 font-semibold", devolucao ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>Devolução de cliente</button>
              </div>
            )}
            {aba === "transferir" && (
              <div>
                <Label>Para a loja</Label>
                <select value={destino} onChange={(e) => setDestino(e.target.value)} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="">Escolha…</option>
                  {destinos.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
                </select>
              </div>
            )}
            {aba === "balanco" ? (
              <div>
                <Label>Quantidade contada na loja</Label>
                <Input value={contado} onChange={(e) => setContado(e.target.value)} inputMode="decimal" autoFocus className="h-11 text-lg font-semibold" />
              </div>
            ) : (
              <div>
                <Label>Quantidade {aba === "entrada" ? "que chegou" : aba === "perda" ? "perdida" : "a transferir"}</Label>
                <Input value={qtd} onChange={(e) => setQtd(e.target.value)} inputMode="decimal" autoFocus className="h-11 text-lg font-semibold" />
              </div>
            )}
            {previa != null && (
              <div className={cn("rounded-md border p-2 text-sm", previa < 0 ? "border-destructive bg-destructive/10" : "bg-muted/40")}>
                {aba === "transferir" ? "Estoque nesta loja" : "Estoque"}: <b>{fmtQtd(atual)}</b> → <b>{fmtQtd(previa)}</b>{un}{" "}
                {aba === "balanco" && diferenca ? <span className={diferenca < 0 ? "text-destructive" : "text-success"}>({diferenca < 0 ? `tira ${fmtQtd(Math.abs(diferenca))}` : `soma ${fmtQtd(diferenca)}`})</span> : null}
                {previa < 0 && <div className="text-xs text-destructive">O estoque não pode ficar negativo.</div>}
              </div>
            )}
            <div>
              <Label>{aba === "transferir" ? "Observação (opcional)" : `Motivo ${aba === "perda" ? "(obrigatório)" : "(opcional)"}`}</Label>
              <Input value={motivo} onChange={(e) => setMotivo(e.target.value)}
                placeholder={aba === "balanco" ? "Balanço (contagem do estoque)" : aba === "perda" ? "Ex.: avaria na prateleira" : aba === "entrada" ? "Ex.: nota 1234 do fornecedor" : "Ex.: pedido da loja"} />
            </div>
            <Button onClick={confirmar} disabled={salvando || (previa != null && previa < 0)} className="h-11 w-full">
              {salvando ? <Loader2 className="animate-spin" /> : aba === "entrada" ? "Dar entrada" : aba === "balanco" ? "Acertar estoque" : aba === "perda" ? "Tirar do estoque" : "Enviar transferência"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
    </>
  );
}

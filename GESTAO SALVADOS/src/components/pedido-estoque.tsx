// Produto sem estoque no PDV: mostra se está num lote não lançado ou em OUTRA loja e deixa o vendedor pedir a transferência.
//  - PainelSemEstoque (PDV): o aviso amarelo com o lote e as outras lojas (botão Pedir);
//  - MeusPedidosEstoque (PDV): acompanha os pedidos do vendedor (enviado / negado);
//  - produto num lote da própria loja ainda não lançado: botão "Pedir para lançar" e AvisoPedidosLancamento para quem lança;
//  - AvisoPedidosEstoque (todas as telas): quem cuida do estoque da loja que tem o produto transfere ou nega.
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRightLeft, Check, Loader2, PackageOpen, PackageSearch, Send, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { usePermissoes } from "@/lib/permissoes";
import { fmtBRL } from "@/lib/format";
import { lerNumero } from "@/lib/precificacao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MesmoCadastroDialog, ligarAoDestino, parecidosDoPedido, type PerguntaMesmo, type ParecidoDestino } from "@/components/mesmo-cadastro";

const fmtQtd = (n: number) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export interface NoLote { lote_id: string; lote_nome: string; titulo: string; quantidade: number; pronto: boolean }
export interface OutraLoja { loja_id: string; loja_nome: string; produto_id: string; titulo: string; codigo_barras: string | null; estoque: number; preco_venda: number;
  /** achado pela comparação de nomes (plural, "700 ML" = "700ml", ordem), não pelas palavras digitadas */
  parecido?: boolean }
/** zerados = produtos desta loja que batem com a busca, mas estão com estoque zerado */
export interface SemEstoque { termo: string; lotes: NoLote[]; outras: OutraLoja[]; zerados: string[];
  /** a busca também achou produto com estoque NESTA loja (a pessoa pediu para ver as outras) */
  temAqui?: boolean }

/** Procura o produto: zerado nesta loja, num lote não lançado desta loja e nas outras lojas. */
export async function procurarSemEstoque(lojaId: string, termo: string, zeradoConhecido?: string): Promise<SemEstoque> {
  const digitos = termo.replace(/\D/g, "");
  // produto bipado/zerado: o da outra loja pode estar sem código de barras, então procura também pelo nome
  const peloNome = zeradoConhecido && zeradoConhecido !== termo ? zeradoConhecido : null;
  const nada = Promise.resolve({ data: [] as unknown[] });
  const [a, b, c, a2, b2, p1] = await Promise.all([
    supabase.rpc("produtos_em_lote_nao_lancado", { _loja_id: lojaId, _termo: termo }),
    supabase.rpc("estoque_outras_lojas", { _loja_id: lojaId, _termo: termo }),
    zeradoConhecido
      ? Promise.resolve({ data: [{ titulo: zeradoConhecido }] })
      : supabase.from("produtos").select("titulo").eq("loja_id", lojaId).eq("ativo", true).lte("estoque_atual", 0)
          .or(digitos.length >= 8 ? `codigo_barras.eq.${digitos}` : `titulo.ilike.%${termo.replace(/[%_,()]/g, "")}%`).limit(5),
    peloNome ? supabase.rpc("produtos_em_lote_nao_lancado", { _loja_id: lojaId, _termo: peloNome }) : nada,
    peloNome ? supabase.rpc("estoque_outras_lojas", { _loja_id: lojaId, _termo: peloNome }) : nada,
    // parecidos no Depósito e nas outras lojas (se der erro, segue só com a busca de sempre)
    digitos.length >= 8 && !peloNome ? nada
      : Promise.resolve(supabase.rpc("parecidos_outros_locais", { _loja_id: lojaId, _termo: peloNome ?? termo })).catch(() => ({ data: [] })),
  ]);
  const lotes = [...((a.data ?? []) as NoLote[]), ...((a2.data ?? []) as NoLote[])];
  const outras = [...((b.data ?? []) as OutraLoja[]), ...((b2.data ?? []) as OutraLoja[]),
    ...((p1.data ?? []) as OutraLoja[]).map((o) => ({ ...o, parecido: true }))];
  return {
    termo,
    lotes: lotes.filter((x, i) => lotes.findIndex((y) => y.lote_nome === x.lote_nome && y.titulo === x.titulo) === i),
    outras: outras.filter((x, i) => outras.findIndex((y) => y.produto_id === x.produto_id) === i),
    zerados: ((c.data ?? []) as { titulo: string }[]).map((x) => x.titulo),
  };
}

export function PainelSemEstoque({ lojaId, info, onClose }: { lojaId: string; info: SemEstoque; onClose: () => void }) {
  const [qtd, setQtd] = useState<Record<string, string>>({});
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState("");
  const [pedidos, setPedidos] = useState<Set<string>>(new Set());

  async function pedir(o: OutraLoja) {
    const q = lerNumero(qtd[o.produto_id] ?? "1") ?? 0;
    if (q <= 0 || q > Number(o.estoque)) return toast.error(`Quantidade entre 1 e ${fmtQtd(o.estoque)}.`);
    setEnviando(o.produto_id);
    const { error } = await supabase.rpc("pedir_estoque", { _loja_pedido: lojaId, _produto_origem_id: o.produto_id, _quantidade: q, _obs: obs || null });
    setEnviando("");
    if (error) return toast.error(error.message);
    setPedidos((s) => new Set(s).add(o.produto_id));
    toast.success(`Pedido enviado para ${o.loja_nome}. Quando transferirem, aparece aqui no PDV.`);
  }

  async function pedirLancamento(a: NoLote) {
    const chave = `${a.lote_id}|${a.titulo}`;
    setEnviando(chave);
    const { error } = await supabase.rpc("pedir_lancamento", { _loja_id: lojaId, _lote_id: a.lote_id, _titulo: a.titulo, _obs: obs || null });
    setEnviando("");
    if (error) return toast.error(error.message);
    setPedidos((s) => new Set(s).add(chave));
    toast.success(`Pedido enviado para quem cuida do estoque. Quando lançarem o produto do lote ${a.lote_nome}, aparece aqui.`);
  }

  const zeradosTxt = info.zerados.slice(0, 3).join(", ") + (info.zerados.length > 3 ? "…" : "");
  // não achou em lugar nenhum: deixa claro se é ESTOQUE ZERADO (cadastrado aqui) ou PRODUTO NÃO CADASTRADO
  if (!info.lotes.length && !info.outras.length && info.temAqui)
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/40 p-3 text-sm">
        <span>Nem o Depósito nem outra loja têm <b>"{info.termo}"</b> em estoque.</span>
        <Button size="icon" variant="ghost" className="size-6" onClick={onClose}><X /></Button>
      </div>
    );
  if (!info.lotes.length && !info.outras.length)
    return (
      <div className="flex items-start justify-between gap-2 rounded-md border-2 border-destructive bg-destructive/10 p-3 text-sm">
        <div>
          {info.zerados.length ? (
            <><div className="font-bold text-destructive">⛔ ESTOQUE ZERADO</div>
              <div><b>{zeradosTxt}</b> está cadastrado nesta loja, mas está com estoque zerado. Também não tem no Depósito, em outra loja nem em lote.</div></>
          ) : (
            <><div className="font-bold text-destructive">⛔ PRODUTO NÃO CADASTRADO</div>
              <div>Não achei <b>"{info.termo}"</b> nesta loja, no Depósito, em outra loja nem em lote. Confira o nome ou o código.</div></>
          )}
        </div>
        <Button size="icon" variant="ghost" className="size-6" onClick={onClose}><X /></Button>
      </div>
    );

  return (
    <div className="space-y-2 rounded-md border-2 border-warning bg-warning/15 p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="font-bold">{info.temAqui ? `"${info.termo}" também foi encontrado:` : `⚠️ "${info.termo}" não tem estoque nesta loja, mas foi encontrado:`}</div>
        <Button size="icon" variant="ghost" className="size-6" onClick={onClose}><X /></Button>
      </div>
      {info.zerados.length > 0 && <div className="text-xs">Nesta loja: <b>{zeradosTxt}</b> está cadastrado, com estoque zerado.</div>}

      {info.lotes.length > 0 && (
        <div>
          <div className="font-semibold">📦 Num lote desta loja que ainda não foi lançado</div>
          <div className="my-1 divide-y rounded border bg-background">
            {info.lotes.map((a) => {
              const chave = `${a.lote_id}|${a.titulo}`;
              return (
                <div key={chave} className="flex flex-wrap items-center gap-2 p-2">
                  <div className="min-w-0 flex-1 basis-48">
                    <div className="font-medium leading-snug">{a.titulo}</div>
                    <div className="text-xs text-muted-foreground">Lote <b className="text-foreground">{a.lote_nome}</b> · {fmtQtd(a.quantidade)} un.{a.pronto ? "" : " · ainda falta aprovar ou dar preço"}</div>
                  </div>
                  {pedidos.has(chave) ? (
                    <span className="rounded bg-success/15 px-2 py-1 text-xs font-semibold text-success">✅ Pedido enviado</span>
                  ) : (
                    <Button size="sm" onClick={() => pedirLancamento(a)} disabled={enviando === chave}>
                      {enviando === chave ? <Loader2 className="animate-spin" /> : <Send />} Pedir para lançar
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
          <div className="text-xs">O pedido aparece para quem cuida do estoque desta loja. <b>Não cadastre o produto de novo</b>: ele entra quando o lote for lançado.</div>
          {info.outras.length === 0 && <Input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Recado (opcional). Ex.: cliente esperando" className="mt-1 h-8 bg-background" />}
        </div>
      )}

      {info.outras.length > 0 && (
        <div className="space-y-1">
          <div className="font-semibold">🏬 No Depósito / em outras lojas</div>
          <div className="divide-y rounded border bg-background">
            {info.outras.map((o) => (
              <div key={o.produto_id} className="flex flex-wrap items-center gap-2 p-2">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="font-medium leading-snug">{o.titulo}
                    {o.parecido && <span className="ml-1 rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-warning-foreground" title="Nome parecido com o que você procurou. Confira se é o mesmo produto antes de pedir.">parecido</span>}</div>
                  <div className="text-xs text-muted-foreground"><b className="text-foreground">{o.loja_nome}</b> tem <b className="text-foreground">{fmtQtd(o.estoque)}</b> · {fmtBRL(Number(o.preco_venda))}</div>
                </div>
                {pedidos.has(o.produto_id) ? (
                  <span className="rounded bg-success/15 px-2 py-1 text-xs font-semibold text-success">✅ Pedido enviado</span>
                ) : (
                  <div className="flex items-center gap-1">
                    <Input value={qtd[o.produto_id] ?? "1"} onChange={(e) => setQtd((x) => ({ ...x, [o.produto_id]: e.target.value }))}
                      inputMode="decimal" className="h-8 w-16 text-right" title="Quantidade a pedir" />
                    <Button size="sm" onClick={() => pedir(o)} disabled={enviando === o.produto_id}>
                      {enviando === o.produto_id ? <Loader2 className="animate-spin" /> : <Send />} Pedir
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Recado para a outra loja (opcional). Ex.: cliente volta amanhã" className="h-8 bg-background" />
          <div className="text-xs">O pedido aparece para quem cuida do estoque da outra loja. Quando transferirem, o produto entra aqui depois que confirmarem o recebimento (Produtos → Estoque → Transferências).</div>
        </div>
      )}
    </div>
  );
}

interface MeuLancamento { id: string; lote_nome: string; titulo: string; status: string }
interface MeuPedido { id: string; loja_origem_nome: string; titulo: string; quantidade: number; status: string; quantidade_enviada: number | null; transferencia_numero: number | null; transferencia_status: string | null }

/** No PDV: os pedidos de estoque do vendedor (de hoje), com aviso quando respondem. */
export function MeusPedidosEstoque({ lojaId }: { lojaId: string }) {
  const [lista, setLista] = useState<MeuPedido[]>([]);
  const [lanc, setLanc] = useState<MeuLancamento[]>([]);
  const anterior = useRef(new Map<string, string>());

  async function carregarLancamentos() {
    const { data, error } = await supabase.rpc("meus_pedidos_lancamento", { _loja_id: lojaId });
    if (error) return;
    const l = (data ?? []) as MeuLancamento[];
    for (const p of l) {
      if (anterior.current.get(p.id) === "pendente" && p.status === "lancado") toast.success(`${p.titulo} foi lançado no estoque. Já pode vender: busque de novo.`, { duration: 10_000 });
      if (anterior.current.get(p.id) === "pendente" && p.status === "negado") toast.error(`O pedido para lançar ${p.titulo} foi negado.`, { duration: 10_000 });
      anterior.current.set(p.id, p.status);
    }
    setLanc(l);
  }

  async function carregar() {
    void carregarLancamentos();
    const { data, error } = await supabase.rpc("meus_pedidos_estoque", { _loja_pedido: lojaId });
    if (error) return;
    const l = (data ?? []) as MeuPedido[];
    for (const p of l) {
      const antes = anterior.current.get(p.id);
      if (antes === "pendente" && p.status === "transferido") toast.success(`${p.loja_origem_nome} enviou ${fmtQtd(p.quantidade_enviada ?? p.quantidade)}× ${p.titulo} (transferência nº ${p.transferencia_numero}). Confirme o recebimento quando chegar.`, { duration: 10_000 });
      if (antes === "pendente" && p.status === "negado") toast.error(`${p.loja_origem_nome} negou o pedido de ${p.titulo}.`, { duration: 10_000 });
      anterior.current.set(p.id, p.status);
    }
    setLista(l);
  }
  useEffect(() => {
    carregar();
    const t = window.setInterval(carregar, 15_000);
    return () => window.clearInterval(t);
  }, [lojaId]);

  const abertos = lista.filter((p) => p.status === "pendente" || (p.status === "transferido" && p.transferencia_status === "em_transito"));
  const lancAbertos = lanc.filter((p) => p.status === "pendente");
  if (!abertos.length && !lancAbertos.length) return null;
  return (
    <div className="rounded-md border bg-muted/40 p-2 text-xs">
      <div className="mb-1 flex items-center gap-1 font-semibold"><Truck className="size-3.5" /> Meus pedidos de estoque</div>
      {lancAbertos.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-x-2">
          <span><b>{p.titulo}</b> do lote {p.lote_nome}</span>
          <span className="text-warning-foreground">· aguardando lançarem…</span>
          <button type="button" className="text-destructive underline" onClick={async () => { await supabase.rpc("cancelar_pedido_lancamento", { _id: p.id }); carregar(); }}>cancelar</button>
        </div>
      ))}
      {abertos.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-x-2">
          <span>{fmtQtd(p.quantidade)}× <b>{p.titulo}</b> de {p.loja_origem_nome}</span>
          {p.status === "pendente"
            ? <span className="text-warning-foreground">· aguardando a outra loja…</span>
            : <span className="font-semibold text-success">· enviado (nº {p.transferencia_numero}), falta confirmar o recebimento</span>}
          {p.status === "pendente" && (
            <button className="text-destructive underline" onClick={async () => { await supabase.rpc("cancelar_pedido_estoque", { _id: p.id }); carregar(); }}>cancelar</button>
          )}
        </div>
      ))}
    </div>
  );
}

interface PedidoPainel { id: string; loja_pedido_nome: string; loja_origem_nome: string; solicitante_nome: string | null; titulo: string; quantidade: number; estoque_atual: number; observacao: string | null }

/** Aviso para quem cuida do estoque da loja que tem o produto: Transferir ou Negar. */
export function AvisoPedidosEstoque() {
  const { role, user } = useAuth();
  const { podeTela } = usePermissoes();
  // mesma regra do banco: perfil de estoque + permissão "Transferências"
  const podeResponder = !!user && (role === "admin" || ((role === "gerente" || role === "estoquista") && podeTela("pdv.transferencias")));
  const [pend, setPend] = useState<PedidoPainel[]>([]);
  const [qtd, setQtd] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState("");
  const [pergunta, setPergunta] = useState<(PerguntaMesmo & { pedido: PedidoPainel }) | null>(null);
  const vistos = useRef(new Set<string>());

  async function carregar() {
    const { data, error } = await supabase.rpc("pedidos_estoque_painel");
    if (error) return;
    const l = (data ?? []) as PedidoPainel[];
    if (l.some((p) => !vistos.current.has(p.id))) {
      try { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = 660; g.gain.value = 0.08; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.25); } catch { /* sem som */ }
    }
    l.forEach((p) => vistos.current.add(p.id));
    setPend(l);
  }
  useEffect(() => {
    if (!podeResponder) { setPend([]); return; }
    carregar();
    const t = window.setInterval(carregar, 15_000);
    return () => window.clearInterval(t);
  }, [podeResponder]);

  async function responder(p: PedidoPainel, transferir: boolean) {
    const q = transferir ? lerNumero(qtd[p.id] ?? String(p.quantidade)) ?? 0 : null;
    if (transferir && (!q || q <= 0 || q > Number(p.estoque_atual))) return toast.error(`Quantidade entre 1 e ${fmtQtd(p.estoque_atual)}.`);
    setOcupado(p.id);
    if (transferir) {
      const lista = await parecidosDoPedido(p.id);
      if (lista.length) {
        setOcupado("");
        return setPergunta({ lista, nomeDestino: p.loja_pedido_nome, titulos: { [lista[0].produto_id]: p.titulo }, pedido: p });
      }
    }
    await responderDeVez(p, transferir, q, []);
  }

  async function responderDeVez(p: PedidoPainel, transferir: boolean, q: number | null, ligar: ParecidoDestino[]) {
    setOcupado(p.id);
    const erroLigar = await ligarAoDestino(ligar);
    if (erroLigar) { setOcupado(""); return toast.error(erroLigar); }
    setPergunta(null);
    const { data, error } = await supabase.rpc("responder_pedido_estoque", { _id: p.id, _transferir: transferir, _quantidade: q });
    setOcupado("");
    if (error) toast.error(error.message);
    else toast.success(transferir ? `${data} enviada para ${p.loja_pedido_nome}. O estoque já saiu daqui.` : "Pedido negado.");
    carregar();
  }

  if (!pend.length) return null;
  return (
    <div className="space-y-2">
      {pergunta && <MesmoCadastroDialog pergunta={pergunta} onCancelar={() => setPergunta(null)}
        onConfirmar={(ligar) => responderDeVez(pergunta.pedido, true, lerNumero(qtd[pergunta.pedido.id] ?? String(pergunta.pedido.quantidade)) ?? 0, ligar)} />}
      {pend.slice(0, 3).map((p) => (
        <div key={p.id} className="rounded-lg border-2 border-primary bg-background p-3 shadow-xl">
          <div className="flex items-center gap-2 text-sm font-bold"><PackageSearch className="size-4 text-primary" /> Pedido de estoque · {p.loja_pedido_nome} <ArrowRightLeft className="size-3.5" /> {p.loja_origem_nome}</div>
          <div className="mt-1 text-sm">
            <b>{p.solicitante_nome ?? "Vendedor"}</b> ({p.loja_pedido_nome}) pede <b>{fmtQtd(p.quantidade)}× {p.titulo}</b>
            <span className="text-muted-foreground"> · {p.loja_origem_nome} tem {fmtQtd(p.estoque_atual)}</span>
          </div>
          {p.observacao && <div className="mt-1 text-xs italic text-muted-foreground">“{p.observacao}”</div>}
          <div className="mt-2 flex items-center gap-2">
            <Input value={qtd[p.id] ?? String(p.quantidade)} onChange={(e) => setQtd((x) => ({ ...x, [p.id]: e.target.value }))} inputMode="decimal" className="h-8 w-16 text-right" title="Quantidade a enviar" />
            <Button size="sm" className="flex-1" disabled={ocupado === p.id} onClick={() => responder(p, true)}>{ocupado === p.id ? <Loader2 className="animate-spin" /> : <Check />} Transferir</Button>
            <Button size="sm" variant="outline" className="text-destructive" disabled={ocupado === p.id} onClick={() => responder(p, false)}><X /> Negar</Button>
          </div>
        </div>
      ))}
      {pend.length > 3 && <div className="rounded bg-primary px-2 py-1 text-center text-xs font-semibold text-primary-foreground">+{pend.length - 3} pedido(s) de estoque</div>}
    </div>
  );
}

interface LancamentoPainel { id: string; loja_nome: string; lote_id: string; lote_nome: string; solicitante_nome: string | null; titulo: string; quantidade: number; pronto: boolean; observacao: string | null }

/** Aviso para quem cuida do estoque: vendedor pediu um produto que está num lote não lançado. Some sozinho quando o item é lançado. */
export function AvisoPedidosLancamento() {
  const { role, user } = useAuth();
  const { podeTela } = usePermissoes();
  // mesma regra do banco: perfil de estoque + permissão "Lotes"
  const podeResponder = !!user && (role === "admin" || ((role === "gerente" || role === "estoquista") && podeTela("pdv.lotes")));
  const [pend, setPend] = useState<LancamentoPainel[]>([]);
  const [ocupado, setOcupado] = useState("");

  async function carregar() {
    const { data, error } = await supabase.rpc("pedidos_lancamento_painel");
    if (!error) setPend((data ?? []) as LancamentoPainel[]);
  }
  useEffect(() => {
    if (!podeResponder) { setPend([]); return; }
    carregar();
    const t = window.setInterval(carregar, 15_000);
    return () => window.clearInterval(t);
  }, [podeResponder]);

  async function negar(p: LancamentoPainel) {
    setOcupado(p.id);
    const { error } = await supabase.rpc("negar_pedido_lancamento", { _id: p.id });
    setOcupado("");
    if (error) toast.error(error.message);
    else toast.success("Pedido negado.");
    carregar();
  }

  if (!pend.length) return null;
  return (
    <div className="space-y-2">
      {pend.slice(0, 2).map((p) => (
        <div key={p.id} className="rounded-lg border-2 border-primary bg-background p-3 shadow-xl">
          <div className="flex items-center gap-2 text-sm font-bold"><PackageOpen className="size-4 text-primary" /> Lançar produto do lote · {p.loja_nome}</div>
          <div className="mt-1 text-sm"><b>{p.solicitante_nome ?? "Vendedor"}</b> precisa vender <b>{p.titulo}</b>
            <span className="text-muted-foreground"> · lote {p.lote_nome} · {fmtQtd(p.quantidade)} un.</span></div>
          <div className="mt-1 text-xs text-muted-foreground">{p.pronto ? "Pronto: abra o lote e clique em Lançar no estoque." : "Abra o lote, confira o preço, aprove o produto e clique em Lançar no estoque."}</div>
          {p.observacao && <div className="mt-1 text-xs italic text-muted-foreground">“{p.observacao}”</div>}
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" className="flex-1" asChild><Link to="/lotes/$id" params={{ id: p.lote_id }}><PackageOpen /> Abrir o lote</Link></Button>
            <Button size="sm" variant="outline" className="text-destructive" disabled={ocupado === p.id} onClick={() => negar(p)}><X /> Negar</Button>
          </div>
        </div>
      ))}
      {pend.length > 2 && <div className="rounded bg-primary px-2 py-1 text-center text-xs font-semibold text-primary-foreground">+{pend.length - 2} pedido(s) para lançar</div>}
    </div>
  );
}

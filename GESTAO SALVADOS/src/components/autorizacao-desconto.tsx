// Autorização de desconto acima do limite do vendedor.
//  - PedirAutorizacaoDialog (PDV): quem autoriza digita o login e a senha no caixa, OU o pedido vai para a tela de quem autoriza;
//  - AvisoAutorizacoes (todas as telas): quem pode autorizar vê os pedidos pendentes e aprova ou nega.
// A trava de verdade é no banco (trava_limite_desconto): a venda só passa com uma autorização aprovada e não usada.
import { useEffect, useRef, useState } from "react";
import { BellRing, Check, KeyRound, Loader2, Send, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { clienteTemporario, supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { usePermissoes } from "@/lib/permissoes";
import { fmtBRL } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvisoPedidosEstoque, AvisoPedidosLancamento } from "@/components/pedido-estoque";
import { AvisoPedidosEdicao } from "@/components/editar-venda-dialog";
import { AvisoPedidosPreco } from "@/components/pedido-preco";

export interface PedidoAut { id: string; pct: number; status: "pendente" | "aprovada" | "negada" | "cancelada" | "usada" }

const pctTxt = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",") + "%";

/** Pede a autorização (cria o pedido no banco). */
export async function pedirAutorizacao(lojaId: string, bruto: number, desconto: number, obs: string): Promise<PedidoAut> {
  const { data, error } = await supabase.rpc("pedir_autorizacao_desconto", { _loja_id: lojaId, _valor_bruto: bruto, _desconto: desconto, _obs: obs || null });
  if (error) throw new Error(error.message);
  return { id: data as string, pct: Math.round((desconto / bruto) * 10000) / 100, status: "pendente" };
}

/** Lê a situação do pedido (o vendedor que pediu pode ver o dele). */
export async function lerAutorizacao(id: string): Promise<{ status: PedidoAut["status"]; pct: number | null; vencida: boolean } | null> {
  const { data } = await supabase.from("autorizacoes_desconto").select("status, pct_autorizado, expira_em").eq("id", id).maybeSingle();
  if (!data) return null;
  return { status: data.status, pct: data.pct_autorizado == null ? null : Number(data.pct_autorizado), vencida: new Date(data.expira_em).getTime() < Date.now() };
}

export function PedirAutorizacaoDialog({ lojaId, bruto, desconto, pct, limite, pedido, onPedido, onClose }: {
  lojaId: string; bruto: number; desconto: number; pct: number; limite: number;
  pedido: PedidoAut | null; onPedido: (p: PedidoAut | null) => void; onClose: () => void;
}) {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState<"" | "senha" | "remoto">("");
  // o pedido aberto ainda serve se for do mesmo desconto
  const pedidoAtual = pedido && pedido.status === "pendente" && Math.abs(pedido.pct - pct) < 0.01 ? pedido : null;

  async function garantirPedido() {
    if (pedidoAtual) return pedidoAtual;
    const p = await pedirAutorizacao(lojaId, bruto, desconto, obs);
    onPedido(p);
    return p;
  }

  async function autorizarAqui(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !senha) return toast.error("Quem autoriza digita o e-mail e a senha dele.");
    setEnviando("senha");
    const tmp = clienteTemporario();
    try {
      const p = await garantirPedido();
      const { error: eLogin } = await tmp.auth.signInWithPassword({ email: email.trim(), password: senha });
      if (eLogin) throw new Error("E-mail ou senha de quem autoriza inválidos.");
      const { error } = await tmp.rpc("responder_autorizacao_desconto", { _id: p.id, _aprovar: true, _modo: "senha" });
      if (error) throw new Error(error.message);
      onPedido({ ...p, status: "aprovada" });
      toast.success(`Desconto de ${pctTxt(p.pct)} autorizado.`);
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      // sai só desta sessão de uso único (não desloga quem autorizou de outros aparelhos)
      await tmp.auth.signOut({ scope: "local" }).catch(() => {});
      setSenha("");
      setEnviando("");
    }
  }

  async function pedirDistancia() {
    setEnviando("remoto");
    try {
      await garantirPedido();
      toast.success("Pedido enviado. Assim que aprovarem, a venda libera sozinha.");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setEnviando("");
    }
  }

  async function desistir() {
    if (pedidoAtual) await supabase.rpc("cancelar_autorizacao_desconto", { _id: pedidoAtual.id });
    onPedido(null);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ShieldCheck className="size-5" /> Autorizar desconto</DialogTitle>
          <DialogDescription>
            Desconto de <b>{fmtBRL(desconto)}</b> em {fmtBRL(bruto)} = <b>{pctTxt(pct)}</b>. Seu limite é {pctTxt(limite)}.
          </DialogDescription>
        </DialogHeader>

        {pedidoAtual ? (
          <div className="flex items-center gap-2 rounded-md border-2 border-warning bg-warning/15 p-3 text-sm">
            <Loader2 className="size-4 shrink-0 animate-spin" />
            <div><b>Aguardando aprovação…</b> O pedido apareceu na tela de quem pode autorizar. Quando aprovarem, a venda libera sozinha (pode fechar esta janela).</div>
          </div>
        ) : (
          <div><Label>Motivo (opcional)</Label><Input value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: cliente levou 3 peças / produto com marca" /></div>
        )}

        <form onSubmit={autorizarAqui} className="space-y-2 rounded-md border p-3">
          <div className="flex items-center gap-2 font-semibold"><KeyRound className="size-4" /> Quem autoriza está aqui</div>
          <p className="text-xs text-muted-foreground">O gerente digita o login e a senha DELE. Vale só para esta venda; o caixa continua no seu nome.</p>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail de quem autoriza" autoComplete="off" inputMode="email" />
          <Input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Senha" autoComplete="new-password" />
          <Button type="submit" className="w-full" disabled={!!enviando}>{enviando === "senha" ? <Loader2 className="animate-spin" /> : <Check />} Autorizar agora</Button>
        </form>

        {!pedidoAtual && (
          <div className="space-y-2 rounded-md border p-3">
            <div className="flex items-center gap-2 font-semibold"><Send className="size-4" /> Pedir à distância</div>
            <p className="text-xs text-muted-foreground">O pedido aparece na tela de quem pode autorizar (em qualquer loja ou no celular). Vale por 15 minutos.</p>
            <Button variant="outline" className="w-full" onClick={pedirDistancia} disabled={!!enviando}>{enviando === "remoto" ? <Loader2 className="animate-spin" /> : <Send />} Enviar pedido</Button>
          </div>
        )}

        <Button variant="ghost" className="text-destructive" onClick={desistir}><X /> {pedidoAtual ? "Cancelar o pedido" : "Fechar"}</Button>
      </DialogContent>
    </Dialog>
  );
}

interface PedidoPainel {
  id: string; loja_nome: string; solicitante_nome: string | null; valor_bruto: number; desconto: number;
  pct_pedido: number; limite_solicitante: number; observacao: string | null; status: string; expira_em: string;
}

function bip() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 880; g.gain.value = 0.08; o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.25);
  } catch { /* sem som */ }
}

/** Aviso flutuante para quem pode autorizar: pedidos de desconto pendentes, com Aprovar / Negar. */
export function AvisoAutorizacoes() {
  const { role, user } = useAuth();
  const { podeAcao } = usePermissoes();
  const podeAutorizar = !!user && (role === "admin" || podeAcao("vendas.autorizar_desconto"));
  const [pend, setPend] = useState<PedidoPainel[]>([]);
  const [ocupado, setOcupado] = useState("");
  const vistos = useRef(new Set<string>());

  async function carregar() {
    const { data, error } = await supabase.rpc("autorizacoes_desconto_painel");
    if (error) return;
    const lista = ((data ?? []) as PedidoPainel[]).filter((p) => p.status === "pendente");
    if (lista.some((p) => !vistos.current.has(p.id))) bip();
    lista.forEach((p) => vistos.current.add(p.id));
    setPend(lista);
  }
  useEffect(() => {
    if (!podeAutorizar) { setPend([]); return; }
    carregar();
    const t = window.setInterval(carregar, 10_000);
    return () => window.clearInterval(t);
  }, [podeAutorizar]);

  async function responder(p: PedidoPainel, aprovar: boolean) {
    setOcupado(p.id);
    const { error } = await supabase.rpc("responder_autorizacao_desconto", { _id: p.id, _aprovar: aprovar, _modo: "remoto" });
    setOcupado("");
    if (error) toast.error(error.message);
    else toast.success(aprovar ? `Desconto de ${pctTxt(Number(p.pct_pedido))} aprovado para ${p.solicitante_nome ?? "o vendedor"}.` : "Pedido negado.");
    carregar();
  }

  if (!pend.length) return null;
  return (
    <div className="space-y-2">
      {pend.slice(0, 3).map((p) => (
        <div key={p.id} className="rounded-lg border-2 border-warning bg-background p-3 shadow-xl">
          <div className="flex items-center gap-2 text-sm font-bold"><BellRing className="size-4 text-warning" /> Pedido de desconto · {p.loja_nome}</div>
          <div className="mt-1 text-sm">
            <b>{p.solicitante_nome ?? "Vendedor"}</b> pede <b>{pctTxt(Number(p.pct_pedido))}</b> ({fmtBRL(Number(p.desconto))}) na venda de {fmtBRL(Number(p.valor_bruto))}
            <span className="text-muted-foreground"> · limite dele(a): {pctTxt(Number(p.limite_solicitante))}</span>
          </div>
          {p.observacao && <div className="mt-1 text-xs italic text-muted-foreground">“{p.observacao}”</div>}
          <div className="mt-2 flex gap-2">
            <Button size="sm" className="flex-1" disabled={ocupado === p.id} onClick={() => responder(p, true)}>{ocupado === p.id ? <Loader2 className="animate-spin" /> : <Check />} Aprovar</Button>
            <Button size="sm" variant="outline" className="flex-1 text-destructive" disabled={ocupado === p.id} onClick={() => responder(p, false)}><X /> Negar</Button>
          </div>
        </div>
      ))}
      {pend.length > 3 && <div className="rounded bg-warning px-2 py-1 text-center text-xs font-semibold text-warning-foreground">+{pend.length - 3} pedido(s)</div>}
    </div>
  );
}

/** Canto da tela: pedidos de desconto e de estoque esperando resposta (para quem pode responder). */
export function AvisosFlutuantes() {
  return (
    <div className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] space-y-2">
      <AvisoAutorizacoes />
      <AvisoPedidosEstoque />
      <AvisoPedidosLancamento />
      <AvisoPedidosEdicao />
      <AvisoPedidosPreco />
    </div>
  );
}

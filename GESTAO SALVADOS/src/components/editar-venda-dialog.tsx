// Editar data/hora e forma de pagamento de uma venda (sem cancelar). Itens, valores e estoque não mudam.
// Quem tem a ação "Editar data e pagamento da venda" salva direto (o banco confere de novo em editar_venda).
// Quem não tem PEDE (vale 15 min): quem autoriza digita a senha ali mesmo ou aprova pelo aviso na tela.
import { useEffect, useRef, useState } from "react";
import { BellRing, Check, KeyRound, Loader2, Plus, Save, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { clienteTemporario, supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { usePermissoes } from "@/lib/permissoes";
import { FORMA_LABEL, OPCOES_PARCELAS } from "@/lib/caixa";
import { fmtDate } from "@/lib/format";
import { FORMAS } from "@/lib/caixa";
import { fmtBRL } from "@/lib/format";
import { lerNumero } from "@/lib/precificacao";
import { formatLocalDateInput, saleDateTimePartsToIso, SALE_TIME_ZONE } from "@/lib/sale-datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Forma = (typeof FORMAS)[number]["id"];
interface FormaCad { id: string; nome: string; tipo: Forma }
interface MeioCad { id: string; forma_id: string; nome: string; loja_id: string | null }
interface Linha { formaCad: string; meio: string; valor: string; parcelas: number }
export interface VendaEditavel { id: string; numero: number; loja_id: string; total: number; data_venda: string; venda_pagamentos: { forma: string; valor: number; troco: number; meio_id?: string | null; parcelas?: number | null }[] }

const horaSP = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: SALE_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const arred = (n: number) => Math.round(n * 100) / 100;

export function EditarVendaDialog({ venda, podeEditar, onClose, onFeito }: { venda: VendaEditavel; podeEditar: boolean; onClose: () => void; onFeito: () => void }) {
  const [data, setData] = useState(formatLocalDateInput(venda.data_venda));
  const [hora, setHora] = useState(horaSP(venda.data_venda));
  const [formas, setFormas] = useState<FormaCad[]>(FORMAS.map((f) => ({ id: f.id, nome: f.label, tipo: f.id })));
  const [meios, setMeios] = useState<MeioCad[]>([]);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  // sem permissão: pedido de autorização
  const [pedidoId, setPedidoId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");

  useEffect(() => {
    Promise.all([
      supabase.from("formas_pagamento").select("id, nome, tipo").eq("ativo", true).order("ordem"),
      supabase.from("meios_pagamento").select("id, forma_id, nome, loja_id").eq("ativo", true).order("nome"),
    ]).then(([f, m]) => {
      const fs = f.data?.length ? (f.data as FormaCad[]) : formas;
      setFormas(fs);
      const ms = (m.data ?? []) as MeioCad[];
      setMeios(ms);
      // pagamentos atuais → linhas (o valor de dinheiro volta com o troco, como foi digitado no caixa)
      setLinhas(venda.venda_pagamentos.map((p) => {
        const meio = p.meio_id ? ms.find((x) => x.id === p.meio_id) : undefined;
        const fc = (meio && fs.find((x) => x.id === meio.forma_id)) ?? fs.find((x) => x.tipo === p.forma) ?? fs[0];
        return { formaCad: fc?.id ?? "", meio: meio?.id ?? "", valor: String(Number(p.valor)).replace(".", ","), parcelas: Number(p.parcelas ?? 1) };
      }));
    });
  }, [venda.id]);

  const total = Number(venda.total);
  const pago = arred(linhas.reduce((s, l) => s + (lerNumero(l.valor) ?? 0), 0));
  const dinheiro = arred(linhas.reduce((s, l) => s + (formas.find((f) => f.id === l.formaCad)?.tipo === "dinheiro" ? lerNumero(l.valor) ?? 0 : 0), 0));
  const troco = arred(pago - total);
  const erroPag = pago < total ? `Falta ${fmtBRL(total - pago)}` : troco > dinheiro ? "Troco só pode sair de pagamento em dinheiro" : "";
  const mudar = (i: number, p: Partial<Linha>) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));

  const dados = () => ({
    _venda_id: venda.id,
    _data_venda: saleDateTimePartsToIso(data, hora),
    _pagamentos: linhas.map((l) => { const forma = formas.find((f) => f.id === l.formaCad)?.tipo ?? "outro"; return { forma, valor: lerNumero(l.valor), meio_id: l.meio || null, parcelas: forma === "credito" ? l.parcelas : 1 }; }),
    _motivo: motivo.trim(),
  });

  async function salvar() {
    if (!motivo.trim()) return toast.error("Informe o motivo da alteração.");
    if (erroPag) return toast.error(erroPag);
    setSalvando(true);
    const { data: msg, error } = await supabase.rpc("editar_venda", dados());
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(String(msg));
    onFeito();
    onClose();
  }

  async function pedir(): Promise<string | null> {
    if (!motivo.trim()) { toast.error("Informe o motivo da alteração."); return null; }
    if (erroPag) { toast.error(erroPag); return null; }
    const { data: id, error } = await supabase.rpc("pedir_edicao_venda", dados());
    if (error) { toast.error(error.message); return null; }
    return id as string;
  }

  async function autorizarAqui(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !senha) return toast.error("Quem autoriza digita o e-mail e a senha dele.");
    setSalvando(true);
    const tmp = clienteTemporario();
    try {
      const id = await pedir();
      if (!id) return;
      const { error: eLogin } = await tmp.auth.signInWithPassword({ email: email.trim(), password: senha });
      if (eLogin) throw new Error("E-mail ou senha de quem autoriza inválidos.");
      const { data: msg, error } = await tmp.rpc("responder_edicao_venda", { _id: id, _aprovar: true, _modo: "senha" });
      if (error) { await supabase.rpc("cancelar_pedido_edicao_venda", { _id: id }); throw new Error(error.message); }
      toast.success(`${msg} (autorizado)`);
      onFeito();
      onClose();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      await tmp.auth.signOut({ scope: "local" }).catch(() => {});
      setSenha("");
      setSalvando(false);
    }
  }

  async function pedirDistancia() {
    setSalvando(true);
    const id = await pedir();
    setSalvando(false);
    if (!id) return;
    setPedidoId(id);
    toast.success("Pedido enviado. Assim que autorizarem, a venda muda sozinha.");
  }

  // pedido à distância: confere a cada 4 segundos
  useEffect(() => {
    if (!pedidoId) return;
    const t = window.setInterval(async () => {
      const { data: p } = await supabase.from("pedidos_edicao_venda").select("status, expira_em").eq("id", pedidoId).maybeSingle();
      if (!p) return;
      if (p.status === "aprovado") { window.clearInterval(t); toast.success(`Venda nº ${venda.numero} alterada (autorizado).`); onFeito(); onClose(); }
      else if (p.status === "negado") { window.clearInterval(t); setPedidoId(null); toast.error("O pedido de alteração foi NEGADO."); }
      else if (p.status !== "pendente" || new Date(p.expira_em).getTime() < Date.now()) { window.clearInterval(t); setPedidoId(null); toast.error("O pedido venceu (15 minutos). Peça de novo."); }
    }, 4000);
    return () => window.clearInterval(t);
  }, [pedidoId]);

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar venda nº {venda.numero}</DialogTitle>
          <DialogDescription>Muda só a data/hora e a forma de pagamento. Os produtos, os valores e o estoque continuam iguais. Fica registrado quem alterou e o motivo.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <div><Label>Data</Label><Input type="date" value={data} max={formatLocalDateInput()} onChange={(e) => setData(e.target.value)} /></div>
            <div><Label>Hora</Label><Input type="time" value={hora} onChange={(e) => setHora(e.target.value)} /></div>
          </div>

          <div className="space-y-2 rounded-md border p-2">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Pagamento</span><span>Total da venda: {fmtBRL(total)}</span>
            </div>
            {linhas.map((l, i) => {
              const fc = formas.find((f) => f.id === l.formaCad);
              const ms = meios.filter((m) => m.forma_id === l.formaCad && (!m.loja_id || m.loja_id === venda.loja_id));
              return (
                <div key={i} className="flex flex-wrap items-center gap-1">
                  <select value={l.formaCad} onChange={(e) => mudar(i, { formaCad: e.target.value, meio: "" })} className="h-9 flex-1 rounded-md border bg-background px-2 text-sm">
                    {formas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                  </select>
                  {ms.length > 0 && (
                    <select value={l.meio} onChange={(e) => mudar(i, { meio: e.target.value })} className="h-9 rounded-md border bg-background px-2 text-sm" title={`Qual ${fc?.nome ?? ""}`}>
                      <option value="">—</option>
                      {ms.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
                    </select>
                  )}
                  {fc?.tipo === "credito" && (
                    <select value={l.parcelas} onChange={(e) => mudar(i, { parcelas: Number(e.target.value) })} className="h-9 rounded-md border bg-background px-2 text-sm" title="Parcelas no cartão de crédito">
                      {OPCOES_PARCELAS.map((n) => <option key={n} value={n}>{n === 1 ? "À vista" : `${n}x`}</option>)}
                    </select>
                  )}
                  <Input value={l.valor} onChange={(e) => mudar(i, { valor: e.target.value })} inputMode="decimal" className="h-9 w-28 text-right" />
                  <Button size="icon" variant="ghost" className="size-9" disabled={linhas.length <= 1} onClick={() => setLinhas((ls) => ls.filter((_, k) => k !== i))} title="Tirar esta forma"><Trash2 className="text-destructive" /></Button>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <Button size="sm" variant="outline" onClick={() => setLinhas((ls) => [...ls, { formaCad: formas[0]?.id ?? "", meio: "", parcelas: 1, valor: String(Math.max(0, arred(total - pago))).replace(".", ",") }])}><Plus /> Outra forma</Button>
              <span className={erroPag ? "font-semibold text-destructive" : "text-muted-foreground"}>
                Pago {fmtBRL(pago)}{troco > 0 && !erroPag ? ` · troco ${fmtBRL(troco)}` : ""}{erroPag ? ` · ${erroPag}` : ""}
              </span>
            </div>
          </div>

          <div><Label>Motivo da alteração</Label><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente pagou no pix, não em dinheiro" /></div>
          {podeEditar ? (
            <Button className="w-full" onClick={salvar} disabled={salvando || !!erroPag || !motivo.trim()}>{salvando ? <Loader2 className="animate-spin" /> : <Save />} Salvar alteração</Button>
          ) : pedidoId ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 rounded-md border-2 border-warning bg-warning/15 p-3 text-sm">
                <Loader2 className="size-4 shrink-0 animate-spin" />
                <div><b>Aguardando autorização…</b> O pedido apareceu para quem pode autorizar. Vale 15 minutos.</div>
              </div>
              <Button variant="ghost" className="text-destructive" onClick={async () => { await supabase.rpc("cancelar_pedido_edicao_venda", { _id: pedidoId }); setPedidoId(null); }}><X /> Cancelar o pedido</Button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="rounded bg-muted p-2 text-xs">Você não tem a permissão de editar venda. Peça a autorização de quem tem:</p>
              <form onSubmit={autorizarAqui} className="space-y-2 rounded-md border p-3">
                <div className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="size-4" /> Quem autoriza está aqui</div>
                <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail de quem autoriza" autoComplete="off" inputMode="email" />
                <Input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Senha" autoComplete="new-password" />
                <Button type="submit" className="w-full" disabled={salvando || !!erroPag || !motivo.trim()}>{salvando ? <Loader2 className="animate-spin" /> : <Check />} Autorizar e salvar</Button>
              </form>
              <div className="space-y-2 rounded-md border p-3">
                <div className="flex items-center gap-2 text-sm font-semibold"><Send className="size-4" /> Pedir à distância</div>
                <p className="text-xs text-muted-foreground">O pedido aparece na tela de quem pode autorizar. Vale por 15 minutos.</p>
                <Button variant="outline" className="w-full" onClick={pedirDistancia} disabled={salvando || !!erroPag || !motivo.trim()}><Send /> Enviar pedido</Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface PedidoEdicao {
  id: string; loja_nome: string; solicitante_nome: string | null; venda_numero: number; venda_total: number;
  data_atual: string; pagamentos_atuais: { forma: string; valor: number }[]; data_nova: string; pagamentos_novos: { forma: string; valor: number }[] | null; motivo: string;
}
const pagTxt = (ps: { forma: string; valor: number }[] | null) => (ps ?? []).map((p) => `${FORMA_LABEL[p.forma] ?? p.forma} ${fmtBRL(Number(p.valor))}`).join(" + ");

/** Aviso para quem pode editar venda: pedidos de alteração de outros usuários (Aprovar / Negar). */
export function AvisoPedidosEdicao() {
  const { role, user } = useAuth();
  const { podeAcao } = usePermissoes();
  const pode = !!user && (role === "admin" || podeAcao("vendas.editar"));
  const [pend, setPend] = useState<PedidoEdicao[]>([]);
  const [ocupado, setOcupado] = useState("");
  const vistos = useRef(new Set<string>());
  async function carregar() {
    const { data, error } = await supabase.rpc("pedidos_edicao_venda_painel");
    if (error) return;
    const l = (data ?? []) as PedidoEdicao[];
    if (l.some((p) => !vistos.current.has(p.id))) {
      try { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); o.frequency.value = 760; g.gain.value = 0.08; o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.25); } catch { /* sem som */ }
    }
    l.forEach((p) => vistos.current.add(p.id));
    setPend(l);
  }
  useEffect(() => {
    if (!pode) { setPend([]); return; }
    carregar();
    const t = window.setInterval(carregar, 10_000);
    return () => window.clearInterval(t);
  }, [pode]);
  async function responder(p: PedidoEdicao, aprovar: boolean) {
    setOcupado(p.id);
    const { data, error } = await supabase.rpc("responder_edicao_venda", { _id: p.id, _aprovar: aprovar, _modo: "remoto" });
    setOcupado("");
    if (error) toast.error(error.message); else toast.success(aprovar ? String(data) : "Pedido negado.");
    carregar();
  }
  if (!pend.length) return null;
  return (
    <div className="space-y-2">
      {pend.slice(0, 3).map((p) => {
        const mudaData = p.data_nova !== p.data_atual && fmtDate(p.data_nova) !== fmtDate(p.data_atual);
        const mudaPag = p.pagamentos_novos && pagTxt(p.pagamentos_novos) !== pagTxt(p.pagamentos_atuais);
        return (
          <div key={p.id} className="rounded-lg border-2 border-warning bg-background p-3 shadow-xl">
            <div className="flex items-center gap-2 text-sm font-bold"><BellRing className="size-4 text-warning" /> Alterar venda nº {p.venda_numero} · {p.loja_nome}</div>
            <div className="mt-1 text-sm"><b>{p.solicitante_nome ?? "Vendedor"}</b> pede para alterar a venda de {fmtBRL(Number(p.venda_total))}:</div>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {mudaData && <li>Data: {fmtDate(p.data_atual)} → <b>{fmtDate(p.data_nova)}</b></li>}
              {mudaPag && <li>Pagamento: {pagTxt(p.pagamentos_atuais)} → <b>{pagTxt(p.pagamentos_novos)}</b></li>}
            </ul>
            <div className="mt-1 text-xs italic text-muted-foreground">“{p.motivo}”</div>
            <div className="mt-2 flex gap-2">
              <Button size="sm" className="flex-1" disabled={ocupado === p.id} onClick={() => responder(p, true)}>{ocupado === p.id ? <Loader2 className="animate-spin" /> : <Check />} Aprovar</Button>
              <Button size="sm" variant="outline" className="flex-1 text-destructive" disabled={ocupado === p.id} onClick={() => responder(p, false)}><X /> Negar</Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

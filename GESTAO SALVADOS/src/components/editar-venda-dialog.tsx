// Editar data/hora e forma de pagamento de uma venda (sem cancelar). Itens, valores e estoque não mudam.
// Só para quem tem a ação "Editar data e pagamento da venda" (o banco confere de novo em editar_venda).
import { useEffect, useState } from "react";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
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
interface Linha { formaCad: string; meio: string; valor: string }
export interface VendaEditavel { id: string; numero: number; loja_id: string; total: number; data_venda: string; venda_pagamentos: { forma: string; valor: number; troco: number; meio_id?: string | null }[] }

const horaSP = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: SALE_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const arred = (n: number) => Math.round(n * 100) / 100;

export function EditarVendaDialog({ venda, onClose, onFeito }: { venda: VendaEditavel; onClose: () => void; onFeito: () => void }) {
  const [data, setData] = useState(formatLocalDateInput(venda.data_venda));
  const [hora, setHora] = useState(horaSP(venda.data_venda));
  const [formas, setFormas] = useState<FormaCad[]>(FORMAS.map((f) => ({ id: f.id, nome: f.label, tipo: f.id })));
  const [meios, setMeios] = useState<MeioCad[]>([]);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);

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
        return { formaCad: fc?.id ?? "", meio: meio?.id ?? "", valor: String(Number(p.valor)).replace(".", ",") };
      }));
    });
  }, [venda.id]);

  const total = Number(venda.total);
  const pago = arred(linhas.reduce((s, l) => s + (lerNumero(l.valor) ?? 0), 0));
  const dinheiro = arred(linhas.reduce((s, l) => s + (formas.find((f) => f.id === l.formaCad)?.tipo === "dinheiro" ? lerNumero(l.valor) ?? 0 : 0), 0));
  const troco = arred(pago - total);
  const erroPag = pago < total ? `Falta ${fmtBRL(total - pago)}` : troco > dinheiro ? "Troco só pode sair de pagamento em dinheiro" : "";
  const mudar = (i: number, p: Partial<Linha>) => setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));

  async function salvar() {
    if (!motivo.trim()) return toast.error("Informe o motivo da alteração.");
    if (erroPag) return toast.error(erroPag);
    setSalvando(true);
    const { data: msg, error } = await supabase.rpc("editar_venda", {
      _venda_id: venda.id,
      _data_venda: saleDateTimePartsToIso(data, hora),
      _pagamentos: linhas.map((l) => ({ forma: formas.find((f) => f.id === l.formaCad)?.tipo ?? "outro", valor: lerNumero(l.valor), meio_id: l.meio || null })),
      _motivo: motivo.trim(),
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(String(msg));
    onFeito();
    onClose();
  }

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
                  <Input value={l.valor} onChange={(e) => mudar(i, { valor: e.target.value })} inputMode="decimal" className="h-9 w-28 text-right" />
                  <Button size="icon" variant="ghost" className="size-9" disabled={linhas.length <= 1} onClick={() => setLinhas((ls) => ls.filter((_, k) => k !== i))} title="Tirar esta forma"><Trash2 className="text-destructive" /></Button>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <Button size="sm" variant="outline" onClick={() => setLinhas((ls) => [...ls, { formaCad: formas[0]?.id ?? "", meio: "", valor: String(Math.max(0, arred(total - pago))).replace(".", ",") }])}><Plus /> Outra forma</Button>
              <span className={erroPag ? "font-semibold text-destructive" : "text-muted-foreground"}>
                Pago {fmtBRL(pago)}{troco > 0 && !erroPag ? ` · troco ${fmtBRL(troco)}` : ""}{erroPag ? ` · ${erroPag}` : ""}
              </span>
            </div>
          </div>

          <div><Label>Motivo da alteração</Label><Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: cliente pagou no pix, não em dinheiro" /></div>
          <Button className="w-full" onClick={salvar} disabled={salvando || !!erroPag || !motivo.trim()}>{salvando ? <Loader2 className="animate-spin" /> : <Save />} Salvar alteração</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

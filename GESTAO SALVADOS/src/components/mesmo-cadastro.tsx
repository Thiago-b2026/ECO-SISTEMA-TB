// Antes de enviar de um local para outro (Depósito → loja, loja → loja, ou atender pedido do PDV): se a loja de destino já tem
// um cadastro PARECIDO que ainda não é o mesmo cadastro, pergunta "Usar o mesmo cadastro?".
//  - Sim: a ficha de origem passa a usar o cadastro da loja (nome e preço da loja) e o estoque soma na ficha que a loja já tem.
//  - Não: segue como antes (a loja recebe uma ficha nova).
import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fmtBRL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface ParecidoDestino {
  produto_id: string; destino_id: string; destino_sku: string | null; destino_titulo: string;
  destino_estoque: number; destino_preco: number; motivo: string;
}
export interface PerguntaMesmo { lista: ParecidoDestino[]; nomeDestino: string; titulos: Record<string, string> }

const fmtQtd = (n: number) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/** Parecidos na loja de destino para os produtos que vão ser enviados (se der erro, segue sem perguntar). */
export async function parecidosNoDestino(destino: string, produtos: string[]): Promise<ParecidoDestino[]> {
  const { data, error } = await supabase.rpc("parecidos_no_destino", { _destino: destino, _produtos: produtos });
  return error ? [] : ((data ?? []) as ParecidoDestino[]);
}
export async function parecidosDoPedido(pedido: string): Promise<ParecidoDestino[]> {
  const { data, error } = await supabase.rpc("parecidos_do_pedido", { _pedido: pedido });
  return error ? [] : ((data ?? []) as ParecidoDestino[]);
}
/** Liga cada produto escolhido ao cadastro da loja de destino. Devolve a mensagem de erro, se houver. */
export async function ligarAoDestino(escolhidos: ParecidoDestino[]): Promise<string | null> {
  for (const e of escolhidos) {
    const { error } = await supabase.rpc("ligar_para_transferir", { _origem_produto: e.produto_id, _destino_produto: e.destino_id });
    if (error) return error.message;
  }
  return null;
}

export function MesmoCadastroDialog({ pergunta, onConfirmar, onCancelar }: {
  pergunta: PerguntaMesmo; onConfirmar: (ligar: ParecidoDestino[]) => unknown; onCancelar: () => void;
}) {
  const [esc, setEsc] = useState<Record<string, boolean>>({});
  const [ocupado, setOcupado] = useState(false);
  const faltam = pergunta.lista.filter((p) => esc[p.produto_id] === undefined).length;
  async function confirmar() {
    setOcupado(true);
    try { await onConfirmar(pergunta.lista.filter((p) => esc[p.produto_id])); } finally { setOcupado(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !ocupado && onCancelar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Usar o mesmo cadastro?</DialogTitle>
          <DialogDescription>
            {pergunta.nomeDestino} já tem um cadastro parecido. Se for o mesmo produto, o estoque soma no cadastro que a loja já tem
            (o envio passa a usar o nome e o preço da loja). Se for outro produto, a loja recebe um cadastro novo.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {pergunta.lista.map((p) => (
            <div key={p.produto_id} className="rounded-md border p-2 text-sm">
              <div><span className="text-muted-foreground">Enviando:</span> <b>{pergunta.titulos[p.produto_id] ?? "—"}</b></div>
              <div><span className="text-muted-foreground">{pergunta.nomeDestino} tem:</span> <b>{p.destino_titulo}</b>
                <span className="text-xs text-muted-foreground"> · {p.destino_sku ?? "sem SKU"} · estoque {fmtQtd(p.destino_estoque)} · {fmtBRL(Number(p.destino_preco))} · {p.motivo}</span></div>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant={esc[p.produto_id] === true ? "default" : "outline"} onClick={() => setEsc((x) => ({ ...x, [p.produto_id]: true }))}>
                  <Check /> Mesmo produto
                </Button>
                <Button size="sm" variant={esc[p.produto_id] === false ? "default" : "outline"} onClick={() => setEsc((x) => ({ ...x, [p.produto_id]: false }))}>
                  <X /> É outro produto
                </Button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onCancelar} disabled={ocupado}>Voltar</Button>
          <Button onClick={confirmar} disabled={ocupado || faltam > 0} className={cn(faltam > 0 && "opacity-60")}>
            {ocupado && <Loader2 className="animate-spin" />} {faltam > 0 ? `Responda ${faltam} item(ns)` : "Continuar o envio"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

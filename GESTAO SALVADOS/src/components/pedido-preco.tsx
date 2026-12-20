// Pedido de BAIXA de preço (cadastro único): um lote ou cadastro trouxe o mesmo produto mais barato.
// Preço maior o banco atualiza sozinho; menor fica esperando aqui quem tem "Autorizar baixa de preço" (admin sempre).
// Autorizou: baixa em todos os locais. Negou: o preço continua o mesmo.
import { useEffect, useState } from "react";
import { Check, TrendingDown, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { usePermissoes } from "@/lib/permissoes";
import { fmtBRL } from "@/lib/format";
import { Button } from "@/components/ui/button";

interface PedidoPreco {
  id: string; loja_nome: string; titulo: string; sku: string | null; preco_atual: number; preco_novo: number;
  origem: string | null; solicitante_nome: string | null; estoque: number | null; created_at: string;
}

export function AvisoPedidosPreco() {
  const { user, role } = useAuth();
  const { podeAcao } = usePermissoes();
  const pode = !!user && (role === "admin" || podeAcao("produtos.autorizar_preco"));
  const [pend, setPend] = useState<PedidoPreco[]>([]);
  const [ocupado, setOcupado] = useState("");

  async function carregar() {
    const { data, error } = await supabase.rpc("pedidos_preco_painel");
    if (!error) setPend((data ?? []) as PedidoPreco[]);
  }
  useEffect(() => {
    if (!pode) { setPend([]); return; }
    void carregar();
    const t = window.setInterval(carregar, 20_000);
    return () => window.clearInterval(t);
  }, [pode]);

  async function responder(p: PedidoPreco, aprovar: boolean) {
    setOcupado(p.id);
    const { error } = await supabase.rpc("responder_pedido_preco", { _id: p.id, _aprovar: aprovar });
    setOcupado("");
    if (error) toast.error(error.message);
    else toast.success(aprovar ? `Preço baixado para ${fmtBRL(Number(p.preco_novo))} em todos os locais.` : "Pedido negado: o preço continua o mesmo.");
    void carregar();
  }

  if (!pend.length) return null;
  return (
    <div className="space-y-2">
      {pend.slice(0, 2).map((p) => (
        <div key={p.id} className="rounded-lg border-2 border-warning bg-background p-3 shadow-xl">
          <div className="flex items-center gap-2 text-sm font-bold"><TrendingDown className="size-4 text-warning" /> Baixar preço? · {p.loja_nome}</div>
          <div className="mt-1 text-sm"><b>{p.titulo}</b>{p.sku && <span className="text-muted-foreground"> · {p.sku}</span>}</div>
          <div className="mt-1 text-sm">
            <span className="line-through text-muted-foreground">{fmtBRL(Number(p.preco_atual))}</span> → <b className="text-destructive">{fmtBRL(Number(p.preco_novo))}</b>
            <span className="text-xs text-muted-foreground"> · muda em todos os locais{p.estoque != null && ` (${Number(p.estoque)} un.)`}</span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{p.origem ?? "Cadastro"}{p.solicitante_nome && ` · por ${p.solicitante_nome}`}</div>
          <div className="mt-2 flex gap-2">
            <Button size="sm" className="flex-1" disabled={ocupado === p.id} onClick={() => responder(p, true)}><Check /> Autorizar</Button>
            <Button size="sm" variant="outline" className="text-destructive" disabled={ocupado === p.id} onClick={() => responder(p, false)}><X /> Manter preço</Button>
          </div>
        </div>
      ))}
      {pend.length > 2 && <div className="rounded bg-warning px-2 py-1 text-center text-xs font-semibold text-warning-foreground">+{pend.length - 2} pedido(s) de preço</div>}
    </div>
  );
}

// Janela "Estoque" do produto: tudo de estoque num lugar só.
//  - Resumo: quanto tem, valor, o mesmo produto nas outras lojas e as últimas movimentações;
//  - Entrada: chegou mercadoria (ou devolução de cliente) → soma;
//  - Balanço: contou na prateleira → informa o número certo e o sistema acerta a diferença (para mais ou para menos);
//  - Perda: avaria, furto, vencido → tira;
//  - Transferir: manda para outra loja (sai daqui na hora; entra lá quando a loja de destino confirmar o recebimento).
// Toda mudança passa pelo banco (movimentar_estoque / enviar_transferencia → stock_movements). Nunca altera o número direto.
import { useEffect, useState } from "react";
import { ArrowDownToLine, ArrowRightLeft, ClipboardCheck, Loader2, PackageMinus, Boxes } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useLoja } from "@/lib/loja";
import { fmtBRL, fmtDate } from "@/lib/format";
import { lerNumero } from "@/lib/precificacao";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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
}

export type AbaEstoque = "resumo" | "entrada" | "balanco" | "perda" | "transferir";

export const TIPO_MOV: Record<string, string> = {
  entrada: "Entrada", venda: "Venda", ajuste: "Balanço / ajuste", perda: "Perda", devolucao: "Devolução",
  cancelamento_venda: "Cancelamento de venda", transferencia_saida: "Transferência (saída)", transferencia_entrada: "Transferência (entrada)",
};

interface Movimento { id: string; tipo: string; quantidade: number; motivo: string | null; created_at: string }
interface OutraLoja { id: string; loja_id: string; estoque_atual: number }

/** aceita "−" do teclado do celular e espaço */
const ler = (v: string) => lerNumero(v.replace(/[−–—]/g, "-").replace(/\s/g, ""));
const fmtQtd = (n: number) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

export function EstoqueProdutoDialog({ produto, abaInicial = "resumo", podeAjustar, podeEntrada, podeTransferir, verCusto, onClose, onFeito }: {
  produto: ProdutoEstoque;
  abaInicial?: AbaEstoque;
  /** balanço e perda (perfil de estoque + ação "Ajustar estoque") */
  podeAjustar: boolean;
  /** entrada (quem ajusta, ou quem pode cadastrar produto) */
  podeEntrada: boolean;
  /** transferir para outra loja (perfil de estoque) */
  podeTransferir: boolean;
  verCusto: boolean;
  onClose: () => void;
  onFeito: () => void;
}) {
  const { lojas } = useLoja();
  const atual = Number(produto.estoque_atual);
  const un = produto.unidade && produto.unidade !== "UN" ? ` ${produto.unidade}` : "";
  const [aba, setAba] = useState<AbaEstoque>(abaInicial);
  const [movs, setMovs] = useState<Movimento[] | null>(null);
  const [outras, setOutras] = useState<OutraLoja[]>([]);
  const [todasLojas, setTodasLojas] = useState<{ id: string; nome: string }[]>([]);
  const nomeLoja = (id: string) => todasLojas.find((l) => l.id === id)?.nome ?? lojas.find((l) => l.id === id)?.nome ?? "—";

  // formulário
  const [qtd, setQtd] = useState("1");
  const [contado, setContado] = useState(String(atual));
  const [devolucao, setDevolucao] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [destino, setDestino] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    supabase.from("stock_movements").select("id, tipo, quantidade, motivo, created_at").eq("produto_id", produto.id)
      .order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => setMovs((data ?? []) as Movimento[]));
    supabase.rpc("lojas_ativas").then(({ data }) => setTodasLojas((data ?? []) as { id: string; nome: string }[]));
    // o mesmo produto nas outras lojas: mesmo código de barras ou mesmo nome
    (async () => {
      const achados = new Map<string, OutraLoja>();
      const ean = (produto.codigo_barras ?? "").replace(/\D/g, "");
      if (ean.length >= 8) {
        const { data } = await supabase.from("produtos").select("id, loja_id, estoque_atual").neq("loja_id", produto.loja_id).eq("ativo", true).eq("codigo_barras", produto.codigo_barras!);
        for (const p of (data ?? []) as OutraLoja[]) achados.set(p.id, p);
      }
      const nome = produto.titulo.replace(/[%_]/g, "");
      const { data } = await supabase.from("produtos").select("id, loja_id, estoque_atual").neq("loja_id", produto.loja_id).eq("ativo", true).ilike("titulo", nome);
      for (const p of (data ?? []) as OutraLoja[]) achados.set(p.id, p);
      setOutras([...achados.values()]);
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

  async function confirmar() {
    if (aba === "transferir") {
      if (!destino) return toast.error("Escolha a loja de destino.");
      if (!q || q <= 0 || q > atual) return toast.error(`Informe a quantidade (máximo ${fmtQtd(atual)}).`);
      setSalvando(true);
      const { data, error } = await supabase.rpc("enviar_transferencia", {
        _origem: produto.loja_id, _destino: destino, _itens: [{ produto_id: produto.id, quantidade: q }], _obs: motivo,
      });
      setSalvando(false);
      if (error) return toast.error(error.message);
      toast.success(`Transferência nº ${data} enviada para ${nomeLoja(destino)}. Lá entra quando confirmarem o recebimento (Produtos → Transferências).`);
      onFeito(); onClose();
      return;
    }
    let tipo: "entrada" | "devolucao" | "ajuste" | "perda";
    let quantidade: number;
    if (aba === "balanco") {
      if (novoContado == null || novoContado < 0) return toast.error("Informe a quantidade contada (0 ou mais).");
      if (!diferenca) return toast.info("O estoque já está nessa quantidade. Nada para acertar.");
      tipo = "ajuste"; quantidade = diferenca;
    } else {
      if (!q || q <= 0) return toast.error("Informe a quantidade (maior que zero).");
      tipo = aba === "entrada" ? (devolucao ? "devolucao" : "entrada") : "perda";
      quantidade = q;
    }
    if (tipo === "perda" && !motivo.trim()) return toast.error("Informe o motivo da perda.");
    const motivoFinal = motivo.trim() || (tipo === "ajuste" ? "Balanço (contagem do estoque)" : "");
    setSalvando(true);
    const { data, error } = await supabase.rpc("movimentar_estoque", { _produto_id: produto.id, _tipo: tipo, _quantidade: quantidade, _motivo: motivoFinal });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Estoque agora: ${fmtQtd(Number(data))}${un}`);
    onFeito(); onClose();
  }

  const ABAS: { id: AbaEstoque; nome: string; icone: typeof Boxes; ok: boolean }[] = [
    { id: "resumo", nome: "Resumo", icone: Boxes, ok: true },
    { id: "entrada", nome: "Entrada", icone: ArrowDownToLine, ok: podeEntrada },
    { id: "balanco", nome: "Balanço", icone: ClipboardCheck, ok: podeAjustar },
    { id: "perda", nome: "Perda", icone: PackageMinus, ok: podeAjustar },
    { id: "transferir", nome: "Transferir", icone: ArrowRightLeft, ok: podeTransferir && atual > 0 },
  ];

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Estoque</DialogTitle>
          <DialogDescription>{produto.titulo} · {produto.sku} · {nomeLoja(produto.loja_id)}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-flow-col auto-cols-fr gap-1 rounded-md border p-0.5">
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
                <div className="text-xs font-semibold text-muted-foreground">NAS OUTRAS LOJAS</div>
                {outras.map((o) => <div key={o.id} className="flex justify-between"><span>{nomeLoja(o.loja_id)}</span><b>{fmtQtd(Number(o.estoque_atual))}{un}</b></div>)}
              </div>
            )}
            <div>
              <div className="mb-1 text-xs font-semibold text-muted-foreground">ÚLTIMAS MOVIMENTAÇÕES</div>
              {movs == null ? <Loader2 className="animate-spin text-muted-foreground" /> : movs.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhuma movimentação.</p>
              ) : (
                <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-sm">
                  {movs.map((m) => (
                    <li key={m.id} className="flex justify-between gap-2 px-2 py-1.5">
                      <div>
                        <div className="font-medium">{TIPO_MOV[m.tipo] ?? m.tipo}</div>
                        <div className="text-xs text-muted-foreground">{fmtDate(m.created_at)}{m.motivo ? ` · ${m.motivo}` : ""}</div>
                      </div>
                      <div className={Number(m.quantidade) > 0 ? "font-semibold text-success" : "font-semibold text-destructive"}>
                        {Number(m.quantidade) > 0 ? "+" : ""}{fmtQtd(Number(m.quantidade))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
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
  );
}

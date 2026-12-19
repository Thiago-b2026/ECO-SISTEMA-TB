import { createFileRoute } from "@tanstack/react-router";
import { Fragment, useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useLoja } from "@/lib/loja";
import { fetchAllRows } from "@/lib/fetch-all";
import { FORMA_LABEL, rotuloPagamento } from "@/lib/caixa";
import { fmtBRL, fmtDate } from "@/lib/format";
import { formatLocalDateInput, localDateRangeToIso } from "@/lib/sale-datetime";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { imprimirComprovanteDaVenda } from "@/lib/comprovante";
import { Exportar } from "@/components/exportar";
import { usePermissoes } from "@/lib/permissoes";

import { History, Printer } from "lucide-react";
import { VendaRetroativaDialog } from "@/components/venda-retroativa-dialog";
import { EditarVendaDialog } from "@/components/editar-venda-dialog";
import { Pencil } from "lucide-react";

export const Route = createFileRoute("/_app/vendas")({ component: PaginaVendas });

interface Venda {
  id: string;
  numero: number;
  loja_id: string;
  vendedor_nome: string | null;
  total: number;
  desconto: number;
  status: "finalizada" | "cancelada";
  origem: "pdv" | "legado";
  data_venda: string;
  data_suspeita: boolean;
  motivo_data_suspeita: string | null;
  motivo_cancelamento: string | null;
  retroativa?: boolean;
  motivo_retroativa?: string | null;
  created_at?: string;
  venda_pagamentos: { forma: string; valor: number; troco: number; meio_id?: string | null; parcelas?: number | null }[];
}
interface Edicao { id: string; created_at: string; motivo: string; antes: { data_venda: string; pagamentos: { forma: string; valor: number; parcelas?: number }[] }; depois: { data_venda: string; pagamentos: { forma: string; valor: number; parcelas?: number }[] } }
interface ItemVenda {
  id: string;
  descricao: string;
  quantidade: number;
  preco_unit: number;
  desconto: number;
  total: number;
}

function PaginaVendas() {
  const { role } = useAuth();
  const { filtroLoja, lojas } = useLoja();
  const gestor = role === "admin" || role === "gerente";
  const { podeAcao } = usePermissoes();
  const hoje = formatLocalDateInput();
  const [de, setDe] = useState(hoje);
  const [ate, setAte] = useState(hoje);
  const [soSuspeitas, setSoSuspeitas] = useState(false);
  // filtros: nº da venda (procura em qualquer data), vendedor e forma de pagamento
  const [numero, setNumero] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [forma, setForma] = useState("");
  const [vendas, setVendas] = useState<Venda[] | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [aba, setAba] = useState<"vendas" | "avulsas" | "nfe" | "nfce">("vendas");
  const [itens, setItens] = useState<Record<string, ItemVenda[]>>({});
  const [retroativa, setRetroativa] = useState(false);
  const podeRetroativa = role === "admin" || podeAcao("vendas.retroativa");
  const podeEditar = role === "admin" || podeAcao("vendas.editar");
  const [editando, setEditando] = useState<Venda | null>(null);
  const [edicoes, setEdicoes] = useState<Record<string, Edicao[]>>({});

  async function carregar() {
    setVendas(null);
    try {
      const ini = localDateRangeToIso(de).start;
      const fim = localDateRangeToIso(ate).end;
      const n = Number(numero.trim());
      const vs = await fetchAllRows<Venda>(() => {
        let q = supabase.from("vendas").select("*, venda_pagamentos(forma, valor, troco, meio_id, parcelas)").order("data_venda", { ascending: false });
        // com o nº preenchido, procura a venda em qualquer data
        q = numero.trim() && Number.isInteger(n) ? q.eq("numero", n) : q.gte("data_venda", ini).lte("data_venda", fim);
        if (filtroLoja) q = q.eq("loja_id", filtroLoja);
        if (soSuspeitas) q = q.eq("data_suspeita", true);
        return q;
      });
      setVendas(vs);
    } catch (e) {
      toast.error((e as Error).message);
      setVendas([]);
    }
  }
  useEffect(() => {
    carregar();
  }, [filtroLoja, de, ate, soSuspeitas, numero]);

  async function abrir(v: Venda) {
    if (aberta === v.id) return setAberta(null);
    setAberta(v.id);
    if (!itens[v.id]) {
      const { data } = await supabase.from("venda_itens").select("id, descricao, quantidade, preco_unit, desconto, total").eq("venda_id", v.id);
      setItens((x) => ({ ...x, [v.id]: (data ?? []) as ItemVenda[] }));
    }
    const { data: ed } = await supabase.from("vendas_edicoes").select("id, created_at, motivo, antes, depois").eq("venda_id", v.id).order("created_at");
    setEdicoes((x) => ({ ...x, [v.id]: (ed ?? []) as Edicao[] }));
  }

  async function cancelar(v: Venda) {
    const motivo = window.prompt(`Cancelar a venda nº ${v.numero} (${fmtBRL(Number(v.total))})? O estoque volta. Informe o motivo:`)?.trim();
    if (!motivo) return;
    const { error } = await supabase.rpc("cancelar_venda", { _venda_id: v.id, _motivo: motivo });
    if (error) return toast.error(error.message);
    toast.success(`Venda nº ${v.numero} cancelada.`);
    carregar();
  }

  const vendedores = [...new Set((vendas ?? []).map((v) => v.vendedor_nome ?? "(sem vendedor)"))].sort();
  const lista = (vendas ?? []).filter((v) => (!vendedor || (v.vendedor_nome ?? "(sem vendedor)") === vendedor) && (!forma || v.venda_pagamentos.some((p) => p.forma === forma)));
  const finalizadas = lista.filter((v) => v.status === "finalizada");
  const total = finalizadas.reduce((s, v) => s + Number(v.total), 0);
  const nomeLoja = (id: string) => lojas.find((l) => l.id === id)?.nome ?? "";

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Vendas e notas</h1>
          <p className="text-sm text-muted-foreground">{finalizadas.length} vendas · {fmtBRL(total)} · ticket {finalizadas.length ? fmtBRL(total / finalizadas.length) : "—"}</p>
        </div>
        {podeRetroativa && <Button variant="outline" onClick={() => setRetroativa(true)}><History /> Lançar venda retroativa</Button>}
      </div>
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {([["vendas", "Vendas (cupom não fiscal)"], ["avulsas", "Notas avulsas"], ["nfe", "Notas fiscais (NF-e)"], ["nfce", "Cupons fiscais (NFC-e)"]] as const).map(([k, l]) => (
          <Button key={k} size="sm" variant={aba === k ? "default" : "ghost"} onClick={() => setAba(k)}>{l}</Button>
        ))}
      </div>
      {aba !== "vendas" ? (
        <Card className="p-6 space-y-2 text-sm">
          <div className="font-semibold">{aba === "avulsas" ? "Notas avulsas" : aba === "nfe" ? "Notas fiscais eletrônicas (NF-e)" : "Cupons fiscais (NFC-e)"} — em construção</div>
          <p className="text-muted-foreground">Entra junto com a emissão fiscal (Focus NFe ou Nuvem Fiscal). Antes disso: preencher o CNPJ, IE e regime de cada loja (Lojas e configurações) e o NCM dos produtos.</p>
        </Card>
      ) : <>
      <Card className="p-4 flex flex-wrap items-end gap-2">
        <div><label className="text-xs">De</label><Input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></div>
        <div><label className="text-xs">Até</label><Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></div>
        <div><label className="text-xs">Nº da venda</label><Input className="w-28" inputMode="numeric" placeholder="qualquer data" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ""))} /></div>
        <div>
          <label className="text-xs">Vendedor</label>
          <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
            <option value="">Todos</option>{vendedores.map((x) => <option key={x}>{x}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs">Pagamento</label>
          <select value={forma} onChange={(e) => setForma(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
            <option value="">Todos</option>{Object.entries(FORMA_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        {(numero || vendedor || forma) && <Button size="sm" variant="ghost" onClick={() => { setNumero(""); setVendedor(""); setForma(""); }}>Limpar filtros</Button>}
        <label className="flex items-center gap-2 text-sm ml-2"><input type="checkbox" checked={soSuspeitas} onChange={(e) => setSoSuspeitas(e.target.checked)} className="size-4 accent-primary" /> Só data suspeita</label>
        <div className="ml-auto">
          <Exportar titulo="Vendas" subtitulo={`${filtroLoja ? nomeLoja(filtroLoja) : "Todas as lojas"} · ${de} a ${ate}`}
            colunas={[{ titulo: "Nº", numero: true }, { titulo: "Data" }, { titulo: "Loja" }, { titulo: "Vendedor" }, { titulo: "Pagamento" }, { titulo: "Total (R$)", numero: true }, { titulo: "Situação" }, { titulo: "Origem" }, { titulo: "Data suspeita" }, { titulo: "Retroativa" }]}
            linhas={() => lista.map((v) => [v.numero, fmtDate(v.data_venda), nomeLoja(v.loja_id), v.vendedor_nome ?? "", v.venda_pagamentos.map((p) => rotuloPagamento(p.forma, p.parcelas)).join(" + "), Number(v.total), v.status, v.origem === "legado" ? "Sistema antigo" : "PDV", v.data_suspeita ? "sim" : "", v.retroativa ? "sim" : ""])} />
        </div>
      </Card>
      <Card className="p-4">
        {vendas == null ? <Loader2 className="animate-spin text-muted-foreground" /> : lista.length === 0 ? <p className="text-sm text-muted-foreground">{numero ? `Nenhuma venda nº ${numero}${filtroLoja ? " nesta loja" : ""}.` : "Nenhuma venda nesse filtro."}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr className="border-b"><th className="py-2 pr-2">Nº</th><th className="py-2 pr-2">Data</th>{!filtroLoja && <th className="py-2 pr-2">Loja</th>}<th className="py-2 pr-2">Vendedor</th><th className="py-2 pr-2">Pagamento</th><th className="py-2 pr-2 text-right">Total</th><th className="py-2 pr-2">Situação</th><th></th></tr></thead>
              <tbody>
                {lista.map((v) => (
                  <Fragment key={v.id}>
                    <tr key={v.id} className={cn("border-b", v.status === "cancelada" && "opacity-60")}>
                      <td className="py-2 pr-2 font-medium">{v.numero}</td>
                      <td className="py-2 pr-2 whitespace-nowrap">
                        {fmtDate(v.data_venda)}
                        {v.data_suspeita && <span title={v.motivo_data_suspeita ?? ""} className="ml-1 inline-flex items-center text-warning"><AlertTriangle className="size-3.5" /></span>}
                      </td>
                      {!filtroLoja && <td className="py-2 pr-2 text-xs">{nomeLoja(v.loja_id)}</td>}
                      <td className="py-2 pr-2">{v.vendedor_nome ?? "—"}</td>
                      <td className="py-2 pr-2 text-xs">{v.venda_pagamentos.map((p) => rotuloPagamento(p.forma, p.parcelas)).join(" + ")}</td>
                      <td className="py-2 pr-2 text-right font-semibold whitespace-nowrap">{fmtBRL(Number(v.total))}</td>
                      <td className="py-2 pr-2">
                        <div className="flex gap-1">
                          {v.status === "cancelada" ? <Badge variant="destructive">Cancelada</Badge> : <Badge variant="outline">Finalizada</Badge>}
                          {v.origem === "legado" && <Badge variant="secondary">Sistema antigo</Badge>}
                          {v.retroativa && <Badge className="bg-warning text-warning-foreground" title={`Lançada em ${v.created_at ? fmtDate(v.created_at) : "—"} · ${v.motivo_retroativa ?? ""}`}>Retroativa</Badge>}
                        </div>
                      </td>
                      <td className="py-2 whitespace-nowrap">
                        <Button size="icon" variant="ghost" title="Comprovante" onClick={async () => { const e = await imprimirComprovanteDaVenda(v.id, nomeLoja(v.loja_id)); if (e) toast.error(e); }}><Printer /></Button>
                        <Button size="icon" variant="ghost" onClick={() => abrir(v)}>{aberta === v.id ? <ChevronUp /> : <ChevronDown />}</Button>
                        {v.status === "finalizada" && <Button size="icon" variant="ghost" title={podeEditar ? "Editar data/hora e forma de pagamento" : "Pedir alteração de data/hora ou pagamento"} onClick={() => setEditando(v)}><Pencil /></Button>}
                        {gestor && podeAcao("vendas.cancelar") && v.status === "finalizada" && v.origem === "pdv" && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => cancelar(v)}>Cancelar</Button>}
                      </td>
                    </tr>
                    {aberta === v.id && (
                      <tr key={v.id + "-itens"} className="border-b bg-muted/30">
                        <td colSpan={8} className="p-3 text-sm">
                          {(itens[v.id] ?? []).map((i) => (
                            <div key={i.id} className="flex justify-between gap-2">
                              <span>{Number(i.quantidade)} × {i.descricao}{Number(i.desconto) > 0 ? ` (desc. ${fmtBRL(Number(i.desconto))})` : ""}</span>
                              <span>{fmtBRL(Number(i.total))}</span>
                            </div>
                          ))}
                          {v.retroativa && <div className="mt-2 text-xs text-muted-foreground">Venda retroativa lançada em {v.created_at ? fmtDate(v.created_at) : "—"} · motivo: {v.motivo_retroativa ?? "—"} · não entrou no caixa.</div>}
                          {!v.retroativa && v.origem !== "legado" && !(edicoes[v.id] ?? []).length && v.created_at && Math.abs(new Date(v.created_at).getTime() - new Date(v.data_venda).getTime()) > 60_000 && (
                            <div className="mt-2 text-xs text-muted-foreground">🕒 Hora informada na Frente de Caixa. Lançada no sistema em {fmtDate(v.created_at)}.</div>
                          )}
                          {(edicoes[v.id] ?? []).map((e) => (
                            <div key={e.id} className="mt-2 rounded border border-warning/50 bg-warning/10 p-2 text-xs">
                              ✏️ Alterada em {fmtDate(e.created_at)} · motivo: {e.motivo}
                              <div className="text-muted-foreground">
                                Antes: {fmtDate(e.antes.data_venda)} · {e.antes.pagamentos.map((p) => `${rotuloPagamento(p.forma, p.parcelas)} ${fmtBRL(Number(p.valor))}`).join(" + ")}
                                {" → "}Depois: {fmtDate(e.depois.data_venda)} · {e.depois.pagamentos.map((p) => `${rotuloPagamento(p.forma, p.parcelas)} ${fmtBRL(Number(p.valor))}`).join(" + ")}
                              </div>
                            </div>
                          ))}
                          {v.motivo_cancelamento && <div className="mt-2 text-destructive">Motivo do cancelamento: {v.motivo_cancelamento}</div>}
                          {v.data_suspeita && <div className="mt-2 text-xs text-muted-foreground">Data suspeita: {v.motivo_data_suspeita === "antes_do_sistema" ? "anterior ao início do sistema" : "posterior ao dia em que foi lançada"}</div>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      </>}
      {retroativa && <VendaRetroativaDialog onClose={() => setRetroativa(false)} onFeito={carregar} />}
      {editando && <EditarVendaDialog venda={editando} podeEditar={podeEditar} onClose={() => setEditando(null)} onFeito={() => { setEdicoes((x) => { const n = { ...x }; delete n[editando.id]; return n; }); setAberta(null); carregar(); }} />}
    </div>
  );
}

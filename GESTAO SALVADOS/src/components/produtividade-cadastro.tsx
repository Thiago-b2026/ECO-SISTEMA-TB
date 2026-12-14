// Produtividade do cadastro: quantos produtos cada usuário cadastrou por dia, em todas as formas
// (lote: busca ML / planilha / manual; produto avulso; planilha de produtos). Vem de produtividade_cadastro().
// Quem não tem "Ver produtividade de todos" vê só a própria (o banco filtra).
import { Fragment, useEffect, useMemo, useState } from "react";
import { BarChart3, Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useLoja } from "@/lib/loja";
import { usePermissoes } from "@/lib/permissoes";
import { exportarExcel } from "@/lib/exportar";
import { formatLocalDateInput } from "@/lib/sale-datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const FORMAS_CADASTRO = ["Lote · busca ML", "Lote · planilha", "Lote · manual", "Produto avulso", "Planilha de produtos"] as const;
export interface LinhaProd { dia: string; user_id: string | null; usuario: string; forma: string; produtos: number; unidades: number }

const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const diaBR = (d: string) => d.split("-").reverse().join("/");

/** soma por usuário: total e por forma */
export function resumoPorUsuario(linhas: LinhaProd[]) {
  const m = new Map<string, { usuario: string; produtos: number; unidades: number; porForma: Record<string, number> }>();
  for (const l of linhas) {
    const k = l.usuario;
    const x = m.get(k) ?? { usuario: k, produtos: 0, unidades: 0, porForma: {} };
    x.produtos += Number(l.produtos);
    x.unidades += Number(l.unidades);
    x.porForma[l.forma] = (x.porForma[l.forma] ?? 0) + Number(l.produtos);
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.produtos - a.produtos);
}

function periodo(atalho: string): [string, string] {
  const hoje = formatLocalDateInput();
  const d = new Date(`${hoje}T12:00:00`);
  const menos = (n: number) => { const x = new Date(d); x.setDate(x.getDate() - n); return formatLocalDateInput(x); };
  if (atalho === "hoje") return [hoje, hoje];
  if (atalho === "ontem") return [menos(1), menos(1)];
  if (atalho === "7") return [menos(6), hoje];
  if (atalho === "passado") {
    const ini = new Date(d.getFullYear(), d.getMonth() - 1, 1, 12);
    const fim = new Date(d.getFullYear(), d.getMonth(), 0, 12);
    return [formatLocalDateInput(ini), formatLocalDateInput(fim)];
  }
  return [hoje.slice(0, 8) + "01", hoje];
}
const ATALHOS = [["hoje", "Hoje"], ["ontem", "Ontem"], ["7", "7 dias"], ["mes", "Este mês"], ["passado", "Mês passado"]] as const;

export function ProdutividadeCadastroDialog({ onClose }: { onClose: () => void }) {
  const { role } = useAuth();
  const { podeAcao } = usePermissoes();
  const { filtroLoja, lojas } = useLoja();
  const veTodos = role === "admin" || podeAcao("produtos.produtividade");
  const [atalho, setAtalho] = useState("mes");
  const [[de, ate], setPer] = useState(periodo("mes"));
  const [linhas, setLinhas] = useState<LinhaProd[] | null>(null);

  useEffect(() => {
    setLinhas(null);
    supabase.rpc("produtividade_cadastro", { _de: de, _ate: ate, _loja_id: filtroLoja ?? null }).then(({ data, error }) => {
      if (error) { toast.error(error.message); setLinhas([]); return; }
      setLinhas((data ?? []) as LinhaProd[]);
    });
  }, [de, ate, filtroLoja]);

  const resumo = useMemo(() => resumoPorUsuario(linhas ?? []), [linhas]);
  const formas = useMemo(() => FORMAS_CADASTRO.filter((f) => (linhas ?? []).some((l) => l.forma === f)), [linhas]);
  const dias = useMemo(() => {
    const m = new Map<string, LinhaProd[]>();
    for (const l of linhas ?? []) m.set(l.dia, [...(m.get(l.dia) ?? []), l]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [linhas]);
  const total = resumo.reduce((s, r) => s + r.produtos, 0);

  function exportar() {
    exportarExcel(`produtividade-cadastro-${de}-a-${ate}`,
      [{ titulo: "Dia" }, { titulo: "Usuário" }, { titulo: "Forma de cadastro" }, { titulo: "Produtos", numero: true }, { titulo: "Unidades", numero: true }],
      (linhas ?? []).map((l) => [diaBR(l.dia), l.usuario, l.forma, Number(l.produtos), Number(l.unidades)]));
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BarChart3 className="size-5" /> Produtividade do cadastro</DialogTitle>
          <DialogDescription>
            Produtos cadastrados por usuário e por dia, em todas as formas: lote (busca no ML, planilha, manual), produto avulso e planilha de produtos ·{" "}
            {filtroLoja ? lojas.find((l) => l.id === filtroLoja)?.nome : "todas as lojas"}{veTodos ? "" : " · você vê só a sua"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-end gap-2">
          {ATALHOS.map(([k, t]) => (
            <Button key={k} size="sm" variant={atalho === k ? "default" : "outline"} onClick={() => { setAtalho(k); setPer(periodo(k)); }}>{t}</Button>
          ))}
          <Input type="date" value={de} max={ate} onChange={(e) => { setAtalho(""); setPer([e.target.value, ate]); }} className="h-8 w-36" />
          <Input type="date" value={ate} min={de} onChange={(e) => { setAtalho(""); setPer([de, e.target.value]); }} className="h-8 w-36" />
          {podeAcao("dados.exportar") && <Button size="sm" variant="outline" className="ml-auto" disabled={!linhas?.length} onClick={exportar}><Download /> Excel</Button>}
        </div>

        {linhas === null ? (
          <div className="py-8 text-center"><Loader2 className="mx-auto animate-spin text-muted-foreground" /></div>
        ) : linhas.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nenhum cadastro nesse período.</p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="p-2 text-left">Usuário</th>
                    {formas.map((f) => <th key={f} className="p-2 text-right">{f}</th>)}
                    <th className="p-2 text-right">Total produtos</th>
                    <th className="p-2 text-right">Unidades</th>
                  </tr>
                </thead>
                <tbody>
                  {resumo.map((r) => (
                    <tr key={r.usuario} className="border-t">
                      <td className="p-2 font-medium">{r.usuario}</td>
                      {formas.map((f) => <td key={f} className="p-2 text-right">{r.porForma[f] ? num(r.porForma[f]) : "—"}</td>)}
                      <td className="p-2 text-right font-bold">{num(r.produtos)}</td>
                      <td className="p-2 text-right text-muted-foreground">{num(r.unidades)}</td>
                    </tr>
                  ))}
                  <tr className="border-t bg-muted/30 font-semibold">
                    <td className="p-2">Total</td>
                    {formas.map((f) => <td key={f} className="p-2 text-right">{num(resumo.reduce((s, r) => s + (r.porForma[f] ?? 0), 0))}</td>)}
                    <td className="p-2 text-right">{num(total)}</td>
                    <td className="p-2 text-right">{num(resumo.reduce((s, r) => s + r.unidades, 0))}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3 className="pt-2 text-sm font-semibold">Histórico por dia</h3>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr><th className="p-2 text-left">Usuário</th><th className="p-2 text-left">Forma de cadastro</th><th className="p-2 text-right">Produtos</th><th className="p-2 text-right">Unidades</th></tr>
                </thead>
                <tbody>
                  {dias.map(([dia, ls]) => (
                    <Fragment key={dia}>
                      <tr className="border-t bg-muted/30">
                        <td colSpan={2} className="p-2 font-semibold">{diaBR(dia)}</td>
                        <td className="p-2 text-right font-semibold">{num(ls.reduce((s, l) => s + Number(l.produtos), 0))}</td>
                        <td className="p-2 text-right text-muted-foreground">{num(ls.reduce((s, l) => s + Number(l.unidades), 0))}</td>
                      </tr>
                      {ls.map((l) => (
                        <tr key={`${dia}${l.usuario}${l.forma}`} className="border-t">
                          <td className="p-2 pl-5">{l.usuario}</td>
                          <td className="p-2 text-muted-foreground">{l.forma}</td>
                          <td className="p-2 text-right">{num(Number(l.produtos))}</td>
                          <td className="p-2 text-right text-muted-foreground">{num(Number(l.unidades))}</td>
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Relatórios: Vendas por horário e Ranking de desconto por vendedor (vieram do painel antigo).
import { useState } from "react";
import { fmtBRL } from "@/lib/format";
import { horasCompletas, ordenarRanking, tabelaPagamentoVendedor, type RelExtra } from "@/lib/relatorio-extra";
import { Exportar } from "@/components/exportar";
import { Colunas, Secao } from "@/components/relatorios-extra";
import { cn } from "@/lib/utils";

const pct = (n: number) => `${Number(n).toFixed(2).replace(".", ",")}%`;

export function VendasPorHorario({ extra, subtitulo }: { extra: RelExtra; subtitulo: string }) {
  const horas = horasCompletas(extra.por_hora);
  const pico = horas.reduce((m, h) => (h.valor > m.valor ? h : m), horas[0]);
  return (
    <Secao titulo="Vendas por horário" desc={pico.valor > 0 ? `pico às ${pico.hora}h (${fmtBRL(pico.valor)} em ${pico.vendas} vendas) · pela hora da venda` : "pela hora da venda"}
      acoes={<Exportar titulo="Vendas por horário" subtitulo={subtitulo}
        colunas={[{ titulo: "Hora" }, { titulo: "Vendas", numero: true }, { titulo: "Faturamento (R$)", numero: true }]}
        linhas={() => horas.map((h) => [`${h.hora}h`, h.vendas, h.valor])} />}>
      <Colunas dados={horas.map((h) => ({ nome: `${h.hora}h`, valor: h.valor, dica: `${h.hora}h às ${h.hora}h59: ${fmtBRL(h.valor)} em ${h.vendas} vendas` }))} />
    </Secao>
  );
}

export function RankingDesconto({ extra, subtitulo }: { extra: RelExtra; subtitulo: string }) {
  const [por, setPor] = useState<"valor" | "pct">("valor");
  const lista = ordenarRanking(extra.desconto_por_vendedor, por);
  const totalPct = Number(extra.bruto) > 0 ? (Number(extra.desconto) / Number(extra.bruto)) * 100 : 0;
  return (
    <Secao titulo="Ranking de desconto por vendedor" desc={`total ${fmtBRL(Number(extra.desconto))} · ${pct(totalPct)} do valor cheio`}
      acoes={<>
        <div className="inline-flex rounded-md border p-0.5">
          {([["valor", "Por valor"], ["pct", "Por %"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setPor(k)} className={cn("rounded px-2.5 py-1 text-xs", por === k ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</button>
          ))}
        </div>
        <Exportar titulo="Ranking de desconto por vendedor" subtitulo={subtitulo}
          colunas={[{ titulo: "Posição", numero: true }, { titulo: "Vendedor" }, { titulo: "Vendas", numero: true }, { titulo: "Vendas com desconto", numero: true },
            { titulo: "Valor cheio (R$)", numero: true }, { titulo: "Vendido (R$)", numero: true }, { titulo: "Desconto (R$)", numero: true }, { titulo: "Desconto (%)", numero: true }]}
          linhas={() => lista.map((x, i) => [i + 1, x.vendedor, Number(x.vendas), Number(x.vendas_com_desconto), Number(x.bruto), Number(x.valor), Number(x.desconto), Number(x.pct)])} />
      </>}>
      {lista.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Sem vendas no período.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-2">#</th><th className="py-1.5 pr-2">Vendedor</th>
                <th className="py-1.5 pr-2 text-right">Vendas</th><th className="py-1.5 pr-2 text-right">Vendido</th>
                <th className="py-1.5 pr-2 text-right">Desconto</th><th className="py-1.5 text-right">%</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((x, i) => (
                <tr key={x.vendedor} className="border-b last:border-0">
                  <td className="py-1.5 pr-2 font-bold text-muted-foreground">{i + 1}º</td>
                  <td className="py-1.5 pr-2 font-medium">{x.vendedor}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums" title={`${x.vendas_com_desconto} com desconto`}>
                    {x.vendas}<span className="ml-1 text-xs text-muted-foreground">({x.vendas_com_desconto} c/ desc.)</span>
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{fmtBRL(Number(x.valor))}</td>
                  <td className={cn("py-1.5 pr-2 text-right font-semibold tabular-nums", Number(x.desconto) > 0 && "text-destructive")}>{fmtBRL(Number(x.desconto))}</td>
                  <td className="py-1.5 text-right tabular-nums">{pct(Number(x.pct))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Secao>
  );
}

/** Formas de pagamento por vendedor (crédito parcelado separado do à vista). */
export function PagamentoPorVendedor({ extra, subtitulo }: { extra: RelExtra; subtitulo: string }) {
  const { colunas, linhas } = tabelaPagamentoVendedor(extra.pagamento_por_vendedor ?? []);
  const totalCol = (f: string) => linhas.reduce((s, l) => s + (l.valores[f] ?? 0), 0);
  return (
    <Secao titulo="Formas de pagamento por vendedor"
      acoes={<Exportar titulo="Formas de pagamento por vendedor" subtitulo={subtitulo}
        colunas={[{ titulo: "Vendedor" }, ...colunas.map((c) => ({ titulo: `${c.nome} (R$)`, numero: true })), { titulo: "Total (R$)", numero: true }]}
        linhas={() => linhas.map((l) => [l.vendedor, ...colunas.map((c) => l.valores[c.forma] ?? 0), l.total])} />}>
      {linhas.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">Sem vendas no período.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-2">Vendedor</th>
                {colunas.map((c) => <th key={c.forma} className="py-1.5 pr-2 text-right">{c.nome}</th>)}
                <th className="py-1.5 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.vendedor} className="border-b last:border-0">
                  <td className="py-1.5 pr-2 font-medium">{l.vendedor}</td>
                  {colunas.map((c) => (
                    <td key={c.forma} className={cn("py-1.5 pr-2 text-right tabular-nums", !l.valores[c.forma] && "text-muted-foreground", c.forma === "credito_parcelado" && l.valores[c.forma] && "font-semibold")}>
                      {l.valores[c.forma] ? fmtBRL(l.valores[c.forma]) : "—"}
                    </td>
                  ))}
                  <td className="py-1.5 text-right font-semibold tabular-nums">{fmtBRL(l.total)}</td>
                </tr>
              ))}
              <tr className="border-t font-semibold">
                <td className="py-1.5 pr-2">Total</td>
                {colunas.map((c) => <td key={c.forma} className="py-1.5 pr-2 text-right tabular-nums">{fmtBRL(totalCol(c.forma))}</td>)}
                <td className="py-1.5 text-right tabular-nums">{fmtBRL(linhas.reduce((s, l) => s + l.total, 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Secao>
  );
}

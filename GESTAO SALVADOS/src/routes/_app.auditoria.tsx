// Auditoria e produtividade (Dashboard → Auditoria e produtividade). Só com a flag da tela (o admin sempre vê).
//  - Produtividade: o que cada usuário lançou por dia (produtos, itens de lote, vendas, financeiro, alterações, exclusões);
//  - Tempo: primeira e última ação do dia e tempo ativo (estimado pelos intervalos entre ações de até 15 min);
//  - Auditoria: cada inserção, alteração e exclusão, com o antes e o depois.
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useLoja } from "@/lib/loja";
import { formatLocalDateInput } from "@/lib/sale-datetime";
import { fmtDateOnly } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Exportar } from "@/components/exportar";
import { AuditoriaRelatorio } from "@/components/auditoria-relatorio";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/auditoria")({ component: Auditoria });

interface Linha {
  dia: string; user_id: string; usuario: string; acoes: number; primeira: string; ultima: string; minutos_ativos: number;
  produtos: number; itens_lote: number; vendas: number; financeiro: number; alteracoes: number; exclusoes: number;
}
type Aba = "produtividade" | "tempo" | "auditoria";
type Visao = "usuario" | "dia";

const NUM = ["acoes", "minutos_ativos", "produtos", "itens_lote", "vendas", "financeiro", "alteracoes", "exclusoes"] as const;
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const dataBR = (d: string) => fmtDateOnly(d + "T12:00:00");
/** 125 → "2h05" */
export const duracao = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}`);
/** Tempo médio por cadastro (produto ou item de lote), em minutos; null se não cadastrou nada. */
export const mediaPorCadastro = (l: Pick<Linha, "minutos_ativos" | "produtos" | "itens_lote">) => {
  const n = Number(l.produtos) + Number(l.itens_lote);
  return n > 0 ? Math.round((Number(l.minutos_ativos) / n) * 10) / 10 : null;
};

/** Soma as linhas (dia × usuário) por usuário, para o total do período. */
export function totalPorUsuario(linhas: Linha[]): (Linha & { dias: number })[] {
  const m = new Map<string, Linha & { dias: number }>();
  for (const l of linhas) {
    const t = m.get(l.user_id);
    if (!t) { m.set(l.user_id, { ...l, ...Object.fromEntries(NUM.map((k) => [k, Number(l[k])])), dias: 1 }); continue; }
    for (const k of NUM) t[k] = Number(t[k]) + Number(l[k]);
    t.dias += 1;
    if (l.primeira < t.primeira) t.primeira = l.primeira;
    if (l.ultima > t.ultima) t.ultima = l.ultima;
  }
  return [...m.values()].sort((a, b) => b.acoes - a.acoes);
}

function Auditoria() {
  const { filtroLoja, lojas } = useLoja();
  const hoje = formatLocalDateInput();
  const [aba, setAba] = useState<Aba>("produtividade");
  const [de, setDe] = useState(hoje.slice(0, 8) + "01");
  const [ate, setAte] = useState(hoje);
  const [visao, setVisao] = useState<Visao>("usuario");
  const [linhas, setLinhas] = useState<Linha[] | null>(null);

  useEffect(() => {
    if (aba === "auditoria") return;
    setLinhas(null);
    supabase.rpc("auditoria_produtividade", { _de: de, _ate: ate, _loja_id: filtroLoja }).then(({ data, error }) => {
      if (error) { toast.error("Não foi possível carregar: " + error.message); setLinhas([]); return; }
      setLinhas((data ?? []) as Linha[]);
    });
  }, [aba, de, ate, filtroLoja]);

  const totais = useMemo(() => totalPorUsuario(linhas ?? []), [linhas]);
  const lojaNome = filtroLoja ? lojas.find((l) => l.id === filtroLoja)?.nome ?? "" : "Todas as lojas";
  const periodo = `${dataBR(de)} a ${dataBR(ate)}`;

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Auditoria e produtividade</h1>
        <p className="text-sm text-muted-foreground">{lojaNome} · o que cada usuário lançou, alterou ou excluiu e o tempo que trabalhou no sistema</p>
      </div>
      <div className="flex flex-wrap gap-2 border-b pb-2">
        {([["produtividade", "Produtividade"], ["tempo", "Tempo"], ["auditoria", "Auditoria"]] as const).map(([k, l]) => (
          <Button key={k} size="sm" variant={aba === k ? "default" : "ghost"} onClick={() => setAba(k)}>{l}</Button>
        ))}
      </div>

      {aba === "auditoria" ? <AuditoriaRelatorio lojaId={filtroLoja} /> : (
        <>
          <Card className="flex flex-wrap items-end gap-2 p-3">
            <div><label className="text-xs">De</label><Input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></div>
            <div><label className="text-xs">Até</label><Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></div>
            <div className="flex gap-1">
              {([["usuario", "Total por usuário"], ["dia", "Por dia"]] as const).map(([k, l]) => (
                <Button key={k} size="sm" variant={visao === k ? "default" : "outline"} onClick={() => setVisao(k)}>{l}</Button>
              ))}
            </div>
            <div className="ml-auto">
              {aba === "produtividade" ? (
                <Exportar titulo="Produtividade" subtitulo={`${lojaNome} ${periodo}`}
                  colunas={[{ titulo: "Dia" }, { titulo: "Usuário" }, { titulo: "Produtos criados", numero: true }, { titulo: "Itens de lote", numero: true }, { titulo: "Vendas", numero: true }, { titulo: "Financeiro", numero: true }, { titulo: "Alterações", numero: true }, { titulo: "Exclusões", numero: true }, { titulo: "Total de ações", numero: true }]}
                  linhas={() => (visao === "dia" ? linhas ?? [] : totais).map((l) => [visao === "dia" ? dataBR(l.dia) : periodo, l.usuario, Number(l.produtos), Number(l.itens_lote), Number(l.vendas), Number(l.financeiro), Number(l.alteracoes), Number(l.exclusoes), Number(l.acoes)])} />
              ) : (
                <Exportar titulo="Tempo no sistema" subtitulo={`${lojaNome} ${periodo}`}
                  colunas={[{ titulo: "Dia" }, { titulo: "Usuário" }, { titulo: "Primeira ação" }, { titulo: "Última ação" }, { titulo: "Tempo ativo (min)", numero: true }, { titulo: "Ações", numero: true }, { titulo: "Min. por cadastro", numero: true }]}
                  linhas={() => (visao === "dia" ? linhas ?? [] : totais).map((l) => [visao === "dia" ? dataBR(l.dia) : periodo, l.usuario, visao === "dia" ? hora(l.primeira) : "", visao === "dia" ? hora(l.ultima) : "", Number(l.minutos_ativos), Number(l.acoes), mediaPorCadastro(l)])} />
              )}
            </div>
          </Card>

          <Card className="p-4">
            {!linhas ? <Loader2 className="animate-spin text-muted-foreground" /> : linhas.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma ação nesse período.</p> : (
              <div className="overflow-x-auto">
                {aba === "produtividade" ? <TabelaProdutividade linhas={visao === "dia" ? linhas : totais} porDia={visao === "dia"} />
                  : <TabelaTempo linhas={visao === "dia" ? linhas : totais} porDia={visao === "dia"} />}
              </div>
            )}
          </Card>
          <p className="text-xs text-muted-foreground">
            {aba === "tempo"
              ? "Tempo ativo é uma estimativa: soma o tempo entre uma ação e a seguinte quando a pausa é de até 15 minutos. Só abrir uma tela, sem salvar nada, não conta."
              : "Produtos criados inclui os que entram ao lançar um lote no estoque (contam para quem lançou). Exclusões de itens de lote acontecem quando um lote inteiro é apagado."}
          </p>
        </>
      )}
    </div>
  );
}

function TabelaProdutividade({ linhas, porDia }: { linhas: (Linha & { dias?: number })[]; porDia: boolean }) {
  const cel = (n: number) => <td className={cn("py-2 pr-2 text-right tabular-nums", !Number(n) && "text-muted-foreground")}>{Number(n)}</td>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground">
        <tr className="border-b">
          {porDia && <th className="py-2 pr-2">Dia</th>}<th className="py-2 pr-2">Usuário</th>
          <th className="py-2 pr-2 text-right">Produtos criados</th><th className="py-2 pr-2 text-right">Itens de lote</th><th className="py-2 pr-2 text-right">Vendas</th>
          <th className="py-2 pr-2 text-right">Financeiro</th><th className="py-2 pr-2 text-right">Alterações</th><th className="py-2 pr-2 text-right">Exclusões</th><th className="py-2 text-right">Total de ações</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={l.user_id + l.dia} className="border-b last:border-0">
            {porDia && <td className="py-2 pr-2 whitespace-nowrap">{dataBR(l.dia)}</td>}
            <td className="py-2 pr-2 font-medium">{l.usuario}{!porDia && l.dias ? <span className="ml-1 text-xs font-normal text-muted-foreground">{l.dias} {l.dias === 1 ? "dia" : "dias"}</span> : null}</td>
            {cel(l.produtos)}{cel(l.itens_lote)}{cel(l.vendas)}{cel(l.financeiro)}{cel(l.alteracoes)}{cel(l.exclusoes)}
            <td className="py-2 text-right font-semibold tabular-nums">{Number(l.acoes)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TabelaTempo({ linhas, porDia }: { linhas: (Linha & { dias?: number })[]; porDia: boolean }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground">
        <tr className="border-b">
          {porDia && <th className="py-2 pr-2">Dia</th>}<th className="py-2 pr-2">Usuário</th>
          {porDia && <><th className="py-2 pr-2">Primeira ação</th><th className="py-2 pr-2">Última ação</th></>}
          <th className="py-2 pr-2 text-right">Tempo ativo</th><th className="py-2 pr-2 text-right">Ações</th><th className="py-2 text-right">Tempo por cadastro</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => {
          const m = mediaPorCadastro(l);
          return (
            <tr key={l.user_id + l.dia} className="border-b last:border-0">
              {porDia && <td className="py-2 pr-2 whitespace-nowrap">{dataBR(l.dia)}</td>}
              <td className="py-2 pr-2 font-medium">{l.usuario}{!porDia && l.dias ? <span className="ml-1 text-xs font-normal text-muted-foreground">{l.dias} {l.dias === 1 ? "dia" : "dias"}</span> : null}</td>
              {porDia && <><td className="py-2 pr-2 tabular-nums">{hora(l.primeira)}</td><td className="py-2 pr-2 tabular-nums">{hora(l.ultima)}</td></>}
              <td className="py-2 pr-2 text-right font-semibold tabular-nums">{duracao(Number(l.minutos_ativos))}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{Number(l.acoes)}</td>
              <td className="py-2 text-right tabular-nums">{m == null ? <span className="text-muted-foreground">—</span> : `${String(m).replace(".", ",")} min`}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

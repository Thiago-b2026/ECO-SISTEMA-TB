import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertTriangle, BarChart3, CalendarDays, Gauge, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useLoja } from "@/lib/loja";
import { fetchAllRows } from "@/lib/fetch-all";
import { fmtBRL, fmtDateOnly } from "@/lib/format";
import { formatLocalDateInput } from "@/lib/sale-datetime";
import { Card } from "@/components/ui/card";
import { Barras } from "@/components/relatorios-extra";
import { PaginaRelatorios } from "@/routes/_app.relatorios";
import { usePermissoes } from "@/lib/permissoes";
import { cn } from "@/lib/utils";

type Aba = "resumo" | "relatorios";

export const Route = createFileRoute("/_app/dashboard")({
  validateSearch: (s: Record<string, unknown>): { aba?: Aba } => (s.aba === "relatorios" ? { aba: "relatorios" } : {}),
  component: Dashboard,
});

interface Rel { faturamento: number; vendas: number; ticket_medio: number; por_dia: { dia: string; valor: number; vendas: number }[] }

const dataBR = (d: string) => fmtDateOnly(d + "T12:00:00");

/** Período anterior de mesmo tamanho, terminando na véspera de "de" (1 dia → "ontem"). */
export function periodoAnterior(de: string, ate: string): { de: string; ate: string; nome: string } {
  const d0 = new Date(de + "T12:00:00");
  const n = Math.round((new Date(ate + "T12:00:00").getTime() - d0.getTime()) / 86400000) + 1;
  const fim = new Date(d0); fim.setDate(fim.getDate() - 1);
  const ini = new Date(d0); ini.setDate(ini.getDate() - n);
  return { de: formatLocalDateInput(ini), ate: formatLocalDateInput(fim), nome: n === 1 ? "o dia anterior" : `os ${n} dias anteriores` };
}

/** Barras do gráfico: um por dia (até 62 dias) ou por mês, preenchendo com zero os dias sem venda. */
export function vendasNoGrafico(de: string, ate: string, porDia: { dia: string; valor: number; vendas: number }[]) {
  const dias: string[] = [];
  for (let d = new Date(de + "T12:00:00"); formatLocalDateInput(d) <= ate; d.setDate(d.getDate() + 1)) dias.push(formatLocalDateInput(d));
  const porMes = dias.length > 62;
  const mapa = new Map<string, { valor: number; vendas: number }>();
  for (const d of dias) mapa.set(porMes ? d.slice(0, 7) : d, { valor: 0, vendas: 0 });
  for (const p of porDia) {
    const k = porMes ? p.dia.slice(0, 7) : p.dia;
    const x = mapa.get(k);
    if (x) { x.valor += Number(p.valor); x.vendas += Number(p.vendas); }
  }
  const dados = [...mapa].map(([k, x]) => {
    const nome = porMes ? `${k.slice(5, 7)}/${k.slice(2, 4)}` : dataBR(k).slice(0, 5);
    return { nome, valor: x.valor, dica: `${porMes ? nome : dataBR(k)}: ${fmtBRL(x.valor)} em ${x.vendas} vendas` };
  });
  return { porMes, dados };
}

const diasAtras = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return formatLocalDateInput(d);
};

function Kpi({ titulo, valor, sub, alerta }: { titulo: string; valor: string; sub?: string; alerta?: boolean }) {
  return (
    <Card className={alerta ? "p-4 border-destructive/40" : "p-4"}>
      <div className="text-sm text-muted-foreground">{titulo}</div>
      <div className={alerta ? "text-2xl font-bold text-destructive" : "text-2xl font-bold"}>{valor}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </Card>
  );
}

function Resumo() {
  const { role } = useAuth();
  const gestor = role === "admin" || role === "gerente";
  const { filtroLoja, lojas } = useLoja();
  const hoje = formatLocalDateInput();
  // período escolhido no calendário (padrão: o mês atual, do dia 01 até hoje)
  const [de, setDe] = useState(hoje.slice(0, 8) + "01");
  const [ate, setAte] = useState(hoje);
  const ant = periodoAnterior(de, ate);
  const soHoje = de === hoje && ate === hoje;
  const [hj, setHj] = useState<Rel | null>(null);
  const [ontem, setOntem] = useState<Rel | null>(null);
  const [top, setTop] = useState<{ descricao: string; receita: number; quantidade: number }[]>([]);
  const [caixas, setCaixas] = useState(0);
  const [estoque, setEstoque] = useState({ un: 0, valor: 0, produtos: 0 });
  const [fin, setFin] = useState({ pagarHoje: 0, vencidos: 0, receber7: 0 });

  useEffect(() => {
    setHj(null);
    Promise.all([
      supabase.rpc("relatorio_vendas", { _loja_id: filtroLoja, _de: de, _ate: ate }),
      supabase.rpc("relatorio_vendas", { _loja_id: filtroLoja, _de: ant.de, _ate: ant.ate }),
      supabase.rpc("relatorio_abc", { _loja_id: filtroLoja, _de: de, _ate: ate }),
    ]).then(([a, b, d]) => {
      setHj(a.data as Rel);
      setOntem(b.data as Rel);
      setTop(((d.data ?? []) as { descricao: string; receita: number; quantidade: number }[]).slice(0, 8));
    });
    let qc = supabase.from("caixas").select("id", { count: "exact", head: true }).eq("status", "aberto");
    if (filtroLoja) qc = qc.eq("loja_id", filtroLoja);
    qc.then(({ count }) => setCaixas(count ?? 0));
    fetchAllRows<{ estoque_atual: number; preco_venda: number }>(() => {
      let q = supabase.from("produtos").select("estoque_atual, preco_venda").eq("ativo", true).gt("estoque_atual", 0);
      if (filtroLoja) q = q.eq("loja_id", filtroLoja);
      return q;
    }).then((ps) => setEstoque({ produtos: ps.length, un: ps.reduce((s, p) => s + Number(p.estoque_atual), 0), valor: ps.reduce((s, p) => s + Number(p.estoque_atual) * Number(p.preco_venda), 0) }));
    if (gestor) {
      let ql = supabase.from("lancamentos").select("tipo, valor, vencimento").eq("status", "aberto").lte("vencimento", diasAtras(-7));
      if (filtroLoja) ql = ql.eq("loja_id", filtroLoja);
      ql.then(({ data }) => {
        const ls = (data ?? []) as { tipo: string; valor: number; vencimento: string }[];
        setFin({
          pagarHoje: ls.filter((l) => l.tipo === "pagar" && l.vencimento === hoje).reduce((s, l) => s + Number(l.valor), 0),
          vencidos: ls.filter((l) => l.tipo === "pagar" && l.vencimento < hoje).reduce((s, l) => s + Number(l.valor), 0),
          receber7: ls.filter((l) => l.tipo === "receber" && l.vencimento >= hoje).reduce((s, l) => s + Number(l.valor), 0),
        });
      });
    }
  }, [filtroLoja, de, ate]);

  const variacao = hj && ontem && Number(ontem.faturamento) > 0 ? ((Number(hj.faturamento) - Number(ontem.faturamento)) / Number(ontem.faturamento)) * 100 : null;
  const grafico = vendasNoGrafico(de, ate > hoje ? hoje : ate, hj?.por_dia ?? []);
  const periodo = soHoje ? `hoje, ${dataBR(hoje)}` : de === ate ? dataBR(de) : `${dataBR(de)} a ${dataBR(ate)}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm text-muted-foreground">{filtroLoja ? lojas.find((l) => l.id === filtroLoja)?.nome : "Todas as lojas"} · {periodo}</p>
        </div>
        <div className="flex items-center gap-1">
          <CalendarDays className="size-4 text-muted-foreground" />
          <Input type="date" value={de} max={ate} onChange={(e) => e.target.value && setDe(e.target.value)} className="h-8 w-36 text-xs" aria-label="De" />
          <span className="text-xs text-muted-foreground">até</span>
          <Input type="date" value={ate} min={de} onChange={(e) => e.target.value && setAte(e.target.value)} className="h-8 w-36 text-xs" aria-label="Até" />
        </div>
      </div>

      {!hj ? <Loader2 className="animate-spin text-muted-foreground" /> : (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Kpi titulo={soHoje ? "Vendas hoje" : "Vendas no período"} valor={fmtBRL(Number(hj.faturamento))}
              sub={variacao == null ? `sem vendas ${ant.nome} para comparar` : `${variacao >= 0 ? "+" : ""}${variacao.toFixed(1)}% vs ${ant.nome}`} />
            <Kpi titulo={soHoje ? "Nº de vendas hoje" : "Nº de vendas"} valor={String(hj.vendas)} sub={`ticket ${fmtBRL(Number(hj.ticket_medio))}`} />
            <Kpi titulo="Caixas abertos agora" valor={String(caixas)} />
            <Kpi titulo="Estoque" valor={fmtBRL(estoque.valor)} sub={`${estoque.un} unidades · ${estoque.produtos} produtos`} />
          </div>
          {gestor && (
            <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
              <Kpi titulo="A pagar hoje" valor={fmtBRL(fin.pagarHoje)} />
              <Kpi titulo="Contas vencidas" valor={fmtBRL(fin.vencidos)} alerta={fin.vencidos > 0} sub={fin.vencidos > 0 ? "veja em Financeiro" : "nada vencido"} />
              <Kpi titulo="A receber (7 dias)" valor={fmtBRL(fin.receber7)} />
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            <Barras titulo={`Vendas ${grafico.porMes ? "por mês" : "por dia"} · ${fmtBRL(Number(hj.faturamento))} em ${hj.vendas} vendas`} dados={grafico.dados} />
            <Barras titulo="Mais vendidos no período" dados={top.map((t) => ({ nome: t.descricao, valor: Number(t.receita), dica: `${t.descricao}: ${fmtBRL(Number(t.receita))} · ${Number(t.quantidade)} un.` }))} />
          </div>
          {fin.vencidos > 0 && gestor && (
            <Card className="p-3 flex items-center gap-2 text-sm border-destructive/40">
              <AlertTriangle className="size-4 text-destructive" /> Existem contas a pagar vencidas. <Link to="/financeiro" className="text-primary hover:underline">Abrir financeiro</Link>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

/** Dashboard com duas abas: RESUMO (o dia da loja) e RELATÓRIOS (só para quem tem a tela Relatórios liberada). */
function Dashboard() {
  const { aba } = Route.useSearch();
  const navigate = useNavigate({ from: "/dashboard" });
  const { podeTela, pode } = usePermissoes();
  const verRelatorios = podeTela("pdv.relatorios") && pode("relatorios");
  const atual: Aba = aba === "relatorios" && verRelatorios ? "relatorios" : "resumo";
  const abas = [
    { id: "resumo" as const, nome: "RESUMO", Icone: Gauge },
    ...(verRelatorios ? [{ id: "relatorios" as const, nome: "RELATÓRIOS", Icone: BarChart3 }] : []),
  ];

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1400px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-bold uppercase">Dashboard</h1>
        {abas.length > 1 && (
          <div className="inline-flex rounded-lg border bg-card p-1" role="tablist">
            {abas.map(({ id, nome, Icone }) => (
              <button key={id} role="tab" aria-selected={atual === id}
                onClick={() => navigate({ search: id === "resumo" ? {} : { aba: id }, replace: true })}
                className={cn("flex items-center gap-1.5 rounded-md px-4 py-1.5 text-sm font-bold", atual === id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                <Icone className="size-4" /> {nome}
              </button>
            ))}
          </div>
        )}
      </div>
      {atual === "relatorios" ? <PaginaRelatorios /> : <Resumo />}
    </div>
  );
}

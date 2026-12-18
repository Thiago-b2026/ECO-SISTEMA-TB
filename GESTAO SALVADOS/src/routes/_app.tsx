import { Link, Outlet, createFileRoute, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { AvisosFlutuantes } from "@/components/autorizacao-desconto";
import { useState } from "react";
import { Building2, ChevronDown, LogOut, Menu } from "lucide-react";
import logoSalvados from "@/assets/logo-salvados.jpg";
import logoSimbolo from "@/assets/logo-simbolo.png";
import { LojaProvider, TODAS, useLoja } from "@/lib/loja";
import { PermissoesProvider, usePermissoes } from "@/lib/permissoes";
import { EscolherEmpresa } from "@/components/escolher-empresa";

/** Menu sempre na barra lateral esquerda (o visual "ERP", com menu no topo, saiu em 21/11/2026 a pedido do usuário). */
function EscolhaVisual() {
  const { precisaEscolher } = useLoja();
  if (precisaEscolher) return <EscolherEmpresa />;
  return <PermissoesProvider><AppShell /></PermissoesProvider>;
}
import { useAuth, homeRouteFor } from "@/lib/auth";
import { NAV, PORTAL_URL, itemDaRota, itemVisivel, montarMenu } from "@/lib/nav";
import { AvisoModoLegado, GuardTela } from "@/components/guard-tela";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Layout protegido: exige login e perfil. A permissão da TELA é checada no GuardTela (acesso por tela). */
export const Route = createFileRoute("/_app")({
  beforeLoad: ({ context, location }) => {
    const { user, role } = context.auth;
    if (!user) throw redirect({ to: "/login" });
    if (!role) throw redirect({ to: "/sem-acesso" });
    if (!itemDaRota(location.pathname)) throw redirect({ to: homeRouteFor(role) });
  },
  component: () => (
    <LojaProvider>
      <EscolhaVisual />
    </LojaProvider>
  ),
});

/** Seletor da loja atual (filiais). Admin também pode ver "Todas as lojas". */
function SeletorLoja() {
  const { role } = useAuth();
  const { lojas, lojaAtual, setLojaAtual } = useLoja();
  if (lojas.length === 0) return null;
  // uma loja só: mostra o nome; mais de uma (ou admin): escolhe no menu sem precisar sair
  if (role !== "admin" && lojas.length === 1) {
    return <div className="px-5 py-2 text-xs opacity-80 border-b border-sidebar-border">Empresa: <b>{lojas[0].nome}</b></div>;
  }
  return (
    <div className="px-3 py-2 border-b border-sidebar-border">
      <label className="flex items-center gap-2 text-xs opacity-80 px-2 mb-1">
        <Building2 className="size-3.5" /> Loja atual
      </label>
      <select
        value={lojaAtual}
        onChange={(e) => setLojaAtual(e.target.value)}
        className="w-full h-9 rounded-md bg-sidebar-accent text-sidebar-foreground px-2 text-sm border border-sidebar-border"
      >
        {role === "admin" && <option value={TODAS}>Todas as lojas</option>}
        {lojas.map((l) => (
          <option key={l.id} value={l.id}>{l.nome}</option>
        ))}
      </select>
    </div>
  );
}

const ROLE_LABEL = { admin: "Admin", gerente: "Gerente", vendedor: "Vendedor", estoquista: "Estoquista", financeiro: "Financeiro" } as const;

function AppShell() {
  const { role, profile, signOut } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const perm = usePermissoes();
  // Trocar a loja remonta a tela aberta: ela busca tudo de novo já com a loja nova (sem precisar apertar F5)
  const { lojaAtual } = useLoja();
  const items = NAV.filter((n) => itemVisivel(n, perm));
  const ativo = (to: string) => pathname === to || pathname.startsWith(to + "/");
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const navigate = useNavigate();
  // Menu em grupos (Dashboard, PDV · Frente de loja, Cadastro de produtos, Cadastro de usuários, Financeiro, CRM e WhatsApp)
  const blocos = montarMenu(items);
  const link = (n: (typeof items)[number], sub = false) => (
    <Link
      key={n.to}
      to={n.to}
      onClick={() => setOpen(false)}
      className={cn(
        "flex items-center gap-3 rounded-lg font-medium transition-colors",
        sub ? "px-3 py-2 pl-9 text-[13px]" : "px-3 py-2.5 text-sm",
        ativo(n.to) ? "bg-sidebar-primary text-sidebar-primary-foreground" : "hover:bg-sidebar-accent",
      )}
    >
      <n.icon className={sub ? "size-4" : "size-5"} />
      {n.label}
    </Link>
  );

  return (
    <div className="min-h-screen flex bg-background">
      <aside
        className={cn(
          "fixed lg:sticky lg:top-0 lg:h-screen inset-y-0 left-0 z-40 w-64 bg-sidebar text-sidebar-foreground flex flex-col transition-transform",
          open ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
      >
        <a href={PORTAL_URL} title="Ir para o Portal do Ecossistema TB" className="block border-b border-sidebar-border bg-black px-6 py-4 hover:opacity-90">
          <img src={logoSalvados} alt="Salvados LP — Garimpo de oportunidades" className="mx-auto w-full max-w-[200px]" />
        </a>
        <SeletorLoja />
        <nav className="flex-1 p-3 space-y-1 overflow-auto">
          {blocos.map((b) => {
            if (b.tipo === "item") return link(b.item);
            // grupo com uma tela só: o próprio grupo é o link
            if (b.itens.length === 1) {
              const so = b.itens[0];
              return (
                <Link
                  key={b.codigo}
                  to={so.to}
                  onClick={() => setOpen(false)}
                  className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold uppercase tracking-wide transition-colors",
                    ativo(so.to) ? "bg-sidebar-primary text-sidebar-primary-foreground" : "hover:bg-sidebar-accent")}
                >
                  <b.icon className="size-5" /> {b.nome}
                </Link>
              );
            }
            const algumAtivo = b.itens.some((i) => ativo(i.to));
            const aberto = abertos[b.codigo] ?? algumAtivo;
            return (
              <div key={b.codigo}>
                <div className={cn("flex w-full items-center rounded-lg text-sm font-semibold uppercase tracking-wide", algumAtivo ? "bg-sidebar-accent" : "hover:bg-sidebar-accent")}>
                  {/* clicar no nome do grupo abre a tela principal e mostra as subtelas */}
                  <button
                    onClick={() => { setAbertos((x) => ({ ...x, [b.codigo]: true })); navigate({ to: b.itens[0].to }); setOpen(false); }}
                    className="flex flex-1 items-center gap-3 px-3 py-2.5 text-left"
                  >
                    <b.icon className="size-5" />
                    <span className="flex-1">{b.nome}</span>
                  </button>
                  <button onClick={() => setAbertos((x) => ({ ...x, [b.codigo]: !aberto }))} className="px-3 py-2.5" aria-label={aberto ? `Fechar ${b.nome}` : `Abrir ${b.nome}`}>
                    <ChevronDown className={cn("size-4 transition-transform", aberto && "rotate-180")} />
                  </button>
                </div>
                {aberto && <div className="space-y-0.5 py-0.5">{b.itens.map((i) => link(i, true))}</div>}
              </div>
            );
          })}
        </nav>
        <div className="p-3 border-t border-sidebar-border">
          <div className="px-3 py-2 text-xs opacity-80">
            <Link to="/conta" onClick={() => setOpen(false)} className="font-semibold truncate block hover:underline" title="Minha conta (nome e senha)">{profile?.nome}</Link>
            <div className="truncate">{profile?.email}</div>
            {role && (
              <div className="mt-1 inline-block px-2 py-0.5 rounded bg-sidebar-accent uppercase tracking-wide">
                {ROLE_LABEL[role]}
              </div>
            )}
          </div>
          <Button variant="ghost" className="w-full justify-start text-sidebar-foreground hover:bg-sidebar-accent" onClick={signOut}>
            <LogOut className="size-4 mr-2" /> Sair
          </Button>
        </div>
      </aside>

      {open && <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="lg:hidden h-14 border-b flex items-center px-4 gap-3 bg-card sticky top-0 z-20">
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Abrir menu">
            <Menu />
          </Button>
          <a href={PORTAL_URL} title="Ir para o Portal do Ecossistema TB" className="flex items-center gap-2 font-semibold hover:underline">
            <img src={logoSimbolo} alt="" className="size-8 rounded" /> Salvados LP
          </a>
        </header>
        <AvisoModoLegado />
        <main className="flex-1">
          <GuardTela key={lojaAtual || "sem-loja"}><Outlet /></GuardTela>
        </main>
        <AvisosFlutuantes />
      </div>
    </div>
  );
}

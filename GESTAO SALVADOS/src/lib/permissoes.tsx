// Permissões por usuário:
//  - por ÁREA (ver / inserir / editar / excluir)
//  - AÇÕES ESPECIAIS (cancelar venda, desconto, sangria, alterar preço...)
//  - acesso POR TELA (src/lib/telas.ts): tela sem flag = bloqueada; admin vê tudo
// Quem manda de verdade é o banco (políticas e gatilhos); aqui escondemos o que não pode.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { SISTEMAS, SISTEMA_ATUAL, TELAS_EDITAVEIS, podeVerTela, sistemasDoUsuario, telasLegado, type MapaTelas, type Sistema } from "@/lib/telas";

export type Modulo = "pessoas" | "produtos" | "lotes" | "vendas" | "caixa" | "financeiro" | "cadastros_financeiros" | "crm" | "relatorios";
export type Acao = "ver" | "inserir" | "editar" | "excluir";
export type ChaveAcao =
  | "vendas.cancelar" | "vendas.desconto" | "vendas.retroativa" | "vendas.autorizar_desconto" | "vendas.editar" | "vendas.editar_hora" | "caixa.sangria" | "caixa.suprimento"
  | "produtos.alterar_preco" | "produtos.ajustar_estoque" | "produtos.inativar" | "produtos.ver_custo" | "produtos.produtividade" | "dados.exportar" | "produtos.autorizar_preco" | "produtos.enviar_deposito";

export const MODULOS: { id: Modulo; nome: string; desc: string; grupo: string }[] = [
  { id: "vendas", nome: "Vendas / PDV", desc: "vender no caixa, ver vendas", grupo: "Loja" },
  { id: "caixa", nome: "Caixa", desc: "abrir e fechar caixa", grupo: "Loja" },
  { id: "pessoas", nome: "Pessoas", desc: "clientes, fornecedores, funcionários", grupo: "Loja" },
  { id: "crm", nome: "CRM e WhatsApp", desc: "listas, campanhas, pedidos", grupo: "Loja" },
  { id: "produtos", nome: "Produtos e estoque", desc: "cadastro, etiquetas, mercadológico, transferências", grupo: "Estoque" },
  { id: "lotes", nome: "Lotes", desc: "lotes, itens, pallets, robô", grupo: "Estoque" },
  { id: "financeiro", nome: "Financeiro", desc: "contas a pagar e receber", grupo: "Gestão" },
  { id: "cadastros_financeiros", nome: "Cadastros financeiros", desc: "formas de pagamento, contas, plano de contas", grupo: "Gestão" },
  { id: "relatorios", nome: "Relatórios", desc: "relatórios e dashboard", grupo: "Gestão" },
];

export const ACOES_ESPECIAIS: { id: ChaveAcao; nome: string; desc: string; grupo: string; risco?: boolean }[] = [
  { id: "vendas.desconto", nome: "Dar desconto na venda", desc: "sem isso, o PDV não aceita desconto · limite em % ao lado (vazio = sem limite)", grupo: "Vendas", risco: true },
  { id: "vendas.autorizar_desconto", nome: "Autorizar desconto acima do limite", desc: "aprova o pedido de desconto de outro vendedor (com a senha no caixa ou pelo aviso na tela) · até o seu próprio limite · desligada até você marcar", grupo: "Vendas", risco: true },
  { id: "vendas.editar", nome: "Editar data e pagamento da venda", desc: "corrige a data/hora e a forma de pagamento sem cancelar (produtos e valores não mudam; pede motivo) · desligada até você marcar", grupo: "Vendas", risco: true },
  { id: "vendas.cancelar", nome: "Cancelar venda", desc: "estorna a venda e devolve o estoque", grupo: "Vendas", risco: true },
  { id: "vendas.retroativa", nome: "Lançar venda retroativa", desc: "venda com data passada, fora do caixa · quantos meses para trás ao lado (vazio = sem limite) · desligada até você marcar", grupo: "Vendas", risco: true },
  { id: "vendas.editar_hora", nome: "Alterar a hora da venda na Frente de Caixa", desc: "no PDV, informa a hora em que a venda aconteceu (só a hora; o dia é sempre hoje) · desligada até você marcar", grupo: "Caixa", risco: true },
  { id: "caixa.sangria", nome: "Fazer sangria", desc: "retirar dinheiro do caixa", grupo: "Caixa", risco: true },
  { id: "caixa.suprimento", nome: "Fazer suprimento", desc: "colocar dinheiro (troco) no caixa", grupo: "Caixa" },
  { id: "produtos.alterar_preco", nome: "Alterar preço de venda", desc: "mudar o preço de um produto", grupo: "Estoque", risco: true },
  { id: "produtos.autorizar_preco", nome: "Autorizar baixa de preço", desc: "quando um lote ou cadastro traz o mesmo produto mais barato, aprova ou nega baixar o preço em todos os locais (preço maior atualiza sozinho) · desligada até você marcar", grupo: "Estoque", risco: true },
  { id: "produtos.enviar_deposito", nome: "Enviar do Depósito para as lojas", desc: "transfere do Depósito Salvados para a loja e atende os pedidos do PDV feitos ao Depósito (precisa do perfil gerente ou estoquista) · desligada até você marcar", grupo: "Estoque", risco: true },
  { id: "produtos.ajustar_estoque", nome: "Ajustar estoque", desc: "lançar perda, ajuste ou devolução", grupo: "Estoque", risco: true },
  { id: "produtos.inativar", nome: "Inativar e reativar produto", desc: "tira o produto do PDV sem apagar o histórico (só com estoque zerado; precisa do perfil gerente ou estoquista) · desligada até você marcar", grupo: "Estoque", risco: true },
  { id: "produtos.ver_custo", nome: "Ver custo dos produtos", desc: "mostra o custo nas telas e exportações", grupo: "Estoque" },
  { id: "produtos.produtividade", nome: "Ver produtividade de todos", desc: "na Produtividade do cadastro vê todos os usuários (sem ela, cada um vê só a sua) · desligada até você marcar", grupo: "Estoque" },
  { id: "dados.exportar", nome: "Exportar Excel / PDF", desc: "baixar listas e relatórios", grupo: "Geral" },
];

export interface LinhaPermissao { modulo: Modulo; ver: boolean; inserir: boolean; editar: boolean; excluir: boolean }
export type MapaModulos = Record<Modulo, LinhaPermissao>;
export type MapaAcoes = Record<ChaveAcao, boolean>;

const linha = (m: Modulo, v: string) => ({ modulo: m, ver: v.includes("V"), inserir: v.includes("I"), editar: v.includes("E"), excluir: v.includes("X") });
const mapa = (padrao: string, exc: Partial<Record<Modulo, string>> = {}) =>
  Object.fromEntries(MODULOS.map((m) => [m.id, linha(m.id, exc[m.id] ?? padrao)])) as MapaModulos;
/** Ações que só valem se o admin marcar uma a uma: ficam fora de "todas" e, sem registro, são NÃO. */
export const ACOES_RESTRITAS: ChaveAcao[] = ["vendas.retroativa", "vendas.autorizar_desconto", "vendas.editar", "vendas.editar_hora", "produtos.inativar", "produtos.produtividade", "produtos.autorizar_preco", "produtos.enviar_deposito"];
const acoes = (on: ChaveAcao[] | "todas") =>
  Object.fromEntries(ACOES_ESPECIAIS.map((a) => [a.id, on === "todas" ? !ACOES_RESTRITAS.includes(a.id) : on.includes(a.id)])) as MapaAcoes;

const telas = (on: string[] | "pdv" | "todas") =>
  Object.fromEntries(TELAS_EDITAVEIS.map((t) => [t.codigo, on === "todas" || (on === "pdv" ? t.sistema === "pdv" : on.includes(t.codigo))])) as MapaTelas;

/** Modelos prontos: um clique e depois ajusta o que quiser. */
export const MODELOS: { id: string; nome: string; desc: string; modulos: MapaModulos; acoes: MapaAcoes; telas: MapaTelas }[] = [
  {
    id: "vendedor", nome: "Vendedor(a) / caixa", desc: "vende, abre e fecha caixa, cadastra cliente",
    modulos: mapa("", { vendas: "VI", caixa: "VIE", pessoas: "VIE", crm: "VIE", produtos: "V" }),
    acoes: acoes(["caixa.suprimento", "caixa.sangria"]),
    telas: telas(["pdv.pdv", "pdv.vendas", "pdv.caixa", "pdv.produtos", "pdv.pessoas", "pdv.crm", "pdv.dashboard"]),
  },
  {
    id: "estoquista", nome: "Estoquista", desc: "lotes, produtos, etiquetas e estoque",
    modulos: mapa("", { produtos: "VIE", lotes: "VIE", pessoas: "V" }),
    acoes: acoes(["produtos.ajustar_estoque", "produtos.ver_custo", "dados.exportar"]),
    telas: telas(["pdv.produtos", "pdv.lotes", "pdv.etiquetas", "pdv.mercadologico", "pdv.transferencias", "pdv.mercado_livre", "pdv.dashboard"]),
  },
  {
    id: "financeiro", nome: "Financeiro", desc: "contas a pagar e receber, baixas, fluxo de caixa e DRE",
    modulos: mapa("", { financeiro: "VIEX", cadastros_financeiros: "VIE", pessoas: "VIE", relatorios: "V" }),
    acoes: acoes(["dados.exportar"]),
    telas: telas(["pdv.financeiro", "pdv.pagamentos", "pdv.contas_bancarias", "pdv.plano_contas", "pdv.pessoas", "pdv.dashboard"]),
  },
  {
    id: "gerente", nome: "Gerente", desc: "tudo da loja, sem excluir cadastros e financeiro",
    modulos: mapa("VIEX", { pessoas: "VIE", financeiro: "VIE", cadastros_financeiros: "VIE" }),
    acoes: acoes("todas"),
    telas: telas("pdv"),
  },
  { id: "consulta", nome: "Só consulta", desc: "vê todas as telas do PDV, não altera nada", modulos: mapa("V"), acoes: acoes(["dados.exportar", "produtos.ver_custo"]), telas: telas("pdv") },
  { id: "tudo", nome: "Liberar tudo", desc: "todas as telas (inclusive RH), áreas e ações", modulos: mapa("VIEX"), acoes: acoes("todas"), telas: telas("todas") },
];

/** Modelo sugerido ao criar um login novo, conforme o perfil escolhido. */
export const MODELO_DO_PERFIL: Partial<Record<string, string>> = { vendedor: "vendedor", estoquista: "estoquista", financeiro: "financeiro", gerente: "gerente" };

export const mapaLiberado = () => mapa("VIEX");
export const acoesLiberadas = () => acoes("todas");

interface Estado {
  pode: (m: Modulo, a?: Acao) => boolean;
  podeAcao: (c: ChaveAcao) => boolean;
  /** Desconto máximo (% do valor bruto da venda): 100 = sem limite, 0 = sem permissão. O banco confere de novo. */
  limiteDesconto: () => number;
  /** Venda retroativa: quantos meses para trás pode lançar. null = sem limite. O banco confere de novo. */
  limiteRetroativaMeses: () => number | null;
  /** Pode ver a tela (código de src/lib/telas.ts)? */
  podeTela: (codigo: string | undefined) => boolean;
  /** Sistemas do ecossistema em que ele tem pelo menos uma tela (menu "Sistemas"). */
  sistemas: Sistema[];
  /** true enquanto as telas não carregaram. */
  carregandoTelas: boolean;
  /** true = minhas_telas deu erro (migration ainda não aplicada): usando o acesso antigo por perfil. */
  modoLegado: boolean;
  recarregar: () => Promise<void>;
}
const Ctx = createContext<Estado>({
  pode: () => true, podeAcao: () => true, limiteDesconto: () => 100, limiteRetroativaMeses: () => null, podeTela: () => true, sistemas: [], carregandoTelas: false, modoLegado: false, recarregar: async () => {},
});

export function PermissoesProvider({ children }: { children: ReactNode }) {
  const { user, role } = useAuth();
  const [linhas, setLinhas] = useState<LinhaPermissao[]>([]);
  const [flags, setFlags] = useState<{ chave: ChaveAcao; permitido: boolean; limite?: number | null }[]>([]);
  const [liberadas, setLiberadas] = useState<Set<string> | null>(null);
  const [modoLegado, setModoLegado] = useState(false);
  const [sistemas, setSistemas] = useState<Sistema[]>([]);
  async function recarregar() {
    if (!user) { setLinhas([]); setFlags([]); setLiberadas(new Set()); return; }
    const [a, b, c, d] = await Promise.all([
      supabase.from("permissoes").select("modulo, ver, inserir, editar, excluir").eq("user_id", user.id),
      supabase.from("permissoes_acoes").select("chave, permitido, limite").eq("user_id", user.id),
      supabase.rpc("minhas_telas", { _app: SISTEMA_ATUAL }),
      supabase.rpc("meus_sistemas"),
    ]);
    setLinhas((a.data ?? []) as LinhaPermissao[]);
    setFlags((b.data ?? []) as { chave: ChaveAcao; permitido: boolean; limite?: number | null }[]);
    if (c.error || d.error) {
      // Proteção na publicação: sem a migration (ou com erro), NÃO bloqueia todo mundo.
      console.warn("minhas_telas indisponível; usando acesso por perfil.", (c.error ?? d.error)?.message);
      setModoLegado(true);
      setLiberadas(null);
    } else {
      setModoLegado(false);
      setLiberadas(new Set(((c.data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : String(Object.values(x as object)[0])))));
      // nome/url vêm do banco (public.sistemas); a ordem também
      setSistemas(((d.data ?? []) as { codigo: string; nome: string; url: string | null; ordem: number }[]).map((x) => ({
        ...(SISTEMAS.find((s) => s.codigo === x.codigo) ?? { ativo: true }),
        codigo: x.codigo as Sistema["codigo"], nome: x.nome, url: x.url, ordem: x.ordem, ativo: true,
      })));
    }
  }
  useEffect(() => {
    setLiberadas(null);
    recarregar();
  }, [user?.id]);
  // O admin muda a permissão com a pessoa já logada (ex.: liberar desconto ou venda retroativa).
  // Relê ao voltar para a janela (no máximo 1 vez por minuto) e a cada 5 minutos, sem precisar sair e entrar.
  useEffect(() => {
    if (!user) return;
    let ultima = Date.now();
    const reler = () => {
      if (document.visibilityState !== "visible" || Date.now() - ultima < 60_000) return;
      ultima = Date.now();
      void recarregar();
    };
    const id = window.setInterval(() => { ultima = 0; reler(); }, 5 * 60_000);
    window.addEventListener("focus", reler);
    document.addEventListener("visibilitychange", reler);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", reler);
      document.removeEventListener("visibilitychange", reler);
    };
  }, [user?.id]);
  const pode = (m: Modulo, a: Acao = "ver") => {
    if (role === "admin") return true;
    const l = linhas.find((x) => x.modulo === m);
    return l ? l[a] : true;
  };
  const podeAcao = (c: ChaveAcao) => role === "admin" || (flags.find((f) => f.chave === c)?.permitido ?? !ACOES_RESTRITAS.includes(c));
  const limiteDesconto = () => {
    if (role === "admin") return 100;
    if (!podeAcao("vendas.desconto")) return 0;
    const l = flags.find((f) => f.chave === "vendas.desconto")?.limite;
    return l == null ? 100 : Number(l);
  };
  const limiteRetroativaMeses = () => {
    if (role === "admin") return null;
    const l = flags.find((f) => f.chave === "vendas.retroativa")?.limite;
    return l == null ? null : Math.ceil(Number(l));
  };
  const efetivas = useMemo(
    () => (modoLegado ? telasLegado(role, (m) => pode(m, "ver")) : liberadas ?? new Set<string>()),
    [modoLegado, liberadas, role, linhas],
  );
  const podeTela = (codigo: string | undefined) => !codigo || podeVerTela(codigo, { admin: role === "admin", liberadas: efetivas });
  // Modo de segurança: admin vê todos os sistemas; os demais só o PDV (acesso antigo).
  const listaSistemas = modoLegado ? sistemasDoUsuario({ admin: role === "admin", liberadas: efetivas }) : sistemas;
  return (
    <Ctx.Provider value={{ pode, podeAcao, limiteDesconto, limiteRetroativaMeses, podeTela, sistemas: listaSistemas, carregandoTelas: !modoLegado && liberadas === null, modoLegado, recarregar }}>
      {children}
    </Ctx.Provider>
  );
}

export const usePermissoes = () => useContext(Ctx);

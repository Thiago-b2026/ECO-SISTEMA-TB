import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { Download, Loader2, PackagePlus, Pencil, Printer, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { useLoja } from "@/lib/loja";
import { fetchAllRows } from "@/lib/fetch-all";
import { fmtBRL } from "@/lib/format";
import { lerNumero } from "@/lib/precificacao";
import { acharDuplicado, acharParecidos, MOTIVOS_OUTRO_PRODUTO, normalizarNome, TEXTO_MOTIVO } from "@/lib/duplicados";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EtiquetasDialog } from "@/components/etiquetas-dialog";
import { FiscalDialog } from "@/components/fiscal-dialog";
import { BotaoCamera } from "@/components/leitor-camera";
import { Exportar } from "@/components/exportar";
import { ImportarProdutosDialog } from "@/components/importar-produtos-dialog";
import { ProdutividadeCadastroDialog } from "@/components/produtividade-cadastro";
import { BuscaMLAvulso } from "@/components/busca-ml-avulso";
import type { Candidato } from "@/lib/lotes";
import { BarChart3 } from "lucide-react";
import { CampoCusto } from "@/components/campo-custo";
import { EstoqueProdutoDialog } from "@/components/estoque-produto-dialog";
import { PaginaEstoque } from "@/components/estoque-aba";
import { baixarModeloProdutos } from "@/lib/importar-produtos";
import { usePermissoes } from "@/lib/permissoes";
import { ABAS_PRODUTOS, abasLiberadas, type AbaProdutos } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { limparNomeProduto } from "@/lib/limpar-nome";
import { cadastroDeOutrosLocais, garantirFicha, passaEstoque, textoOutros, type CadastroDeFora, type EstoqueFora } from "@/lib/cadastro-locais";
import { camposDaCategoria, camposFaltando, categoriasParaEscolher, nomeComVariacao, useCamposCategoria, type Atributos } from "@/lib/categorias";
import { CamposAtributos, ListaVariacoes, ListasDeOpcoes, variacaoVazia, type Variacao } from "@/components/variacoes-campos";
import { PaginaMercadologico } from "@/routes/_app.mercadologico";
import { PaginaLotes } from "@/routes/_app.lotes.index";
import { EditorEtiquetas } from "@/routes/_app.etiquetas";

import { Boxes, FileText, EyeOff, Eye, Trash2 } from "lucide-react";

const CODIGOS_ABAS = ABAS_PRODUTOS.map((a) => a.aba) as string[];

export const Route = createFileRoute("/_app/produtos")({
  validateSearch: (s: Record<string, unknown>): { aba?: AbaProdutos } =>
    typeof s.aba === "string" && CODIGOS_ABAS.includes(s.aba) && s.aba !== "cadastro" ? { aba: s.aba as AbaProdutos } : {},
  component: PaginaProdutos,
});

const CONTEUDO_ABA: Record<AbaProdutos, ComponentType> = {
  cadastro: CadastroProdutos,
  estoque: PaginaEstoque,
  mercadologico: PaginaMercadologico,
  lotes: PaginaLotes,
  etiquetas: EditorEtiquetas,
};

/** CADASTROS → PRODUTOS: uma tela com abas. Cada aba só aparece para quem tem aquela tela liberada. */
function PaginaProdutos() {
  const { aba } = Route.useSearch();
  const navigate = useNavigate({ from: "/produtos" });
  const perm = usePermissoes();
  const abas = abasLiberadas(ABAS_PRODUTOS, perm);
  const atual = abas.find((a) => a.aba === (aba ?? "cadastro")) ?? abas[0];
  if (!atual) return null; // sem nenhuma aba: a trava de tela já mostra "Acesso negado"
  const Conteudo = CONTEUDO_ABA[atual.aba];
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4 lg:px-6 lg:pt-6">
        <h1 className="text-2xl font-bold uppercase">Produtos</h1>
        {abas.length > 1 && (
          <div className="inline-flex max-w-full flex-wrap rounded-lg border bg-card p-1" role="tablist">
            {abas.map((a) => (
              <button key={a.aba} role="tab" aria-selected={atual.aba === a.aba}
                onClick={() => navigate({ search: a.aba === "cadastro" ? {} : { aba: a.aba }, replace: true })}
                className={cn("rounded-md px-3 py-1.5 text-xs font-bold sm:text-sm", atual.aba === a.aba ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                {a.nome}
              </button>
            ))}
          </div>
        )}
      </div>
      <Conteudo key={atual.aba} />
    </div>
  );
}

export interface Produto {
  id: string;
  loja_id: string;
  sku: string;
  codigo_barras: string | null;
  titulo: string;
  categoria: string | null;
  grade: string;
  preco_venda: number;
  preco_de: number | null;
  custo_unit: number | null;
  estoque_atual: number;
  foto_url: string | null;
  ativo: boolean;
  ncm: string | null;
  cest: string | null;
  cfop: string;
  origem: number;
  unidade: string;
  /** só cadastro: produto de outro local que ainda não tem ficha aqui (estoque 0) */
  outros?: EstoqueFora[];
}

/** Aba CADASTRO: lista de produtos, estoque, etiquetas, inativar/reativar e excluir. */
function CadastroProdutos() {
  const { role } = useAuth();
  const { filtroLoja, lojas } = useLoja();
  const podeEstoque = role === "admin" || role === "gerente" || role === "estoquista";
  const { podeAcao, pode, podeTela } = usePermissoes();
  // Cadastrar (Produto avulso e Importar planilha): perfil de estoque OU flag "Cadastro de produto" + área Produtos com
  // "Inserir". Mesma regra de pode_cadastrar_produto() no banco.
  const podeCadastrar = podeEstoque || (podeTela("pdv.produtos") && pode("produtos", "inserir"));
  const verCusto = podeEstoque && podeAcao("produtos.ver_custo");
  const ajustar = podeEstoque && podeAcao("produtos.ajustar_estoque");
  const [produtos, setProdutos] = useState<Produto[] | null>(null);
  /** cadastrados em outro local e ainda sem ficha neste: aparecem com estoque 0 */
  const [deFora, setDeFora] = useState<CadastroDeFora[]>([]);
  const [abrindo, setAbrindo] = useState("");
  const [busca, setBusca] = useState("");
  const [soComEstoque, setSoComEstoque] = useState(true);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [etiquetas, setEtiquetas] = useState(false);
  /** janela Estoque (resumo, entrada, balanço, perda, transferir) */
  const [estoque, setEstoque] = useState<Produto | null>(null);
  const [novo, setNovo] = useState(false);
  const [importar, setImportar] = useState(false);
  const [produtividade, setProdutividade] = useState(false);
  const [fiscal, setFiscal] = useState<Produto | null>(null);
  const [editando, setEditando] = useState<Produto | null>(null);
  const gestor = role === "admin" || role === "gerente";
  // inativar/reativar: perfil de estoque + flag "Inativar e reativar produto" (o banco confere de novo)
  const podeInativar = podeEstoque && pode("produtos", "editar") && podeAcao("produtos.inativar");
  // excluir produto: admin, ou gerente com a área Produtos → Excluir (o banco confere de novo)
  const podeExcluir = role === "admin" || (role === "gerente" && pode("produtos", "excluir"));
  const [situacao, setSituacao] = useState<"ativos" | "inativos" | "todos">("ativos");
  /** Produtos que nunca tiveram nenhum movimento (só neles o botão Excluir fica ativo). */
  const [excluiveis, setExcluiveis] = useState<Set<string>>(new Set());
  const [excluindo, setExcluindo] = useState<Produto | null>(null);

  async function mudarAtivo(p: Produto, ativo: boolean) {
    if (!ativo && Number(p.estoque_atual) !== 0) {
      toast.error("Não pode inativar com estoque. Faça o balanço e zere antes.");
      setEstoque(p);
      return;
    }
    if (!ativo && !window.confirm(`Inativar "${p.titulo}"? Ele some da busca do PDV, mas continua nos relatórios e no histórico.`)) return;
    const { data, error } = await supabase.from("produtos").update({ ativo }).eq("id", p.id).select("id");
    if (error) return toast.error(error.message);
    if (!data?.length) return toast.error("Sem permissão para inativar ou reativar produto.");
    toast.success(ativo ? "Produto reativado." : "Produto inativado.");
    carregar();
  }

  async function excluir(p: Produto) {
    const { error } = await supabase.rpc("excluir_produto", { _id: p.id });
    if (error) return toast.error(error.message);
    toast.success("Produto excluído.");
    setExcluindo(null);
    carregar();
  }

  async function carregar() {
    setProdutos(null);
    try {
      const ps = await fetchAllRows<Produto>(() => {
        let q = supabase.from("produtos").select("*").order("created_at", { ascending: false });
        if (filtroLoja) q = q.eq("loja_id", filtroLoja);
        return q;
      });
      const fora = filtroLoja ? await cadastroDeOutrosLocais(filtroLoja).catch((e) => { toast.error("Não carreguei o cadastro dos outros locais: " + (e as Error).message); return []; }) : [];
      setDeFora(fora);
      setProdutos(ps);
      // local ainda sem estoque (ex.: Depósito novo): mostra o cadastro inteiro em vez de uma lista vazia
      if (fora.length && !ps.some((p) => p.ativo && Number(p.estoque_atual) > 0)) setSoComEstoque(false);
      if (podeExcluir) {
        // sem a migration 0022 a função não existe: só não mostra o botão Excluir
        const { data } = await supabase.rpc("produtos_excluiveis", { _loja_id: filtroLoja });
        setExcluiveis(new Set(((data ?? []) as unknown[]).map((x) => (typeof x === "string" ? x : Object.values(x as object)[0] as string))));
      }
    } catch (e) {
      toast.error("Não foi possível carregar: " + (e as Error).message);
      setProdutos([]);
    }
  }
  useEffect(() => {
    setSoComEstoque(true);
    setDeFora([]);
    carregar();
    setSelecionados(new Set());
  }, [filtroLoja]);

  /** Produto só de cadastro: cria a ficha deste local (estoque 0) na hora de usar. */
  async function comFicha(p: Produto, abrir: (p: Produto) => void) {
    if (!p.outros) return abrir(p);
    if (!filtroLoja || abrindo) return;
    if (!podeCadastrar) return toast.info(`${textoOutros(p.outros)}. Peça uma transferência ou fale com o estoque.`);
    setAbrindo(p.id);
    try {
      const id = await garantirFicha(p.id, filtroLoja);
      const { data, error } = await supabase.from("produtos").select("*").eq("id", id).single();
      if (error) throw error;
      abrir(data as Produto);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setAbrindo(""); }
  }

  const todos = useMemo<Produto[]>(() => [
    ...(produtos ?? []),
    ...deFora.map((d) => ({ ...d, loja_id: filtroLoja ?? "", custo_unit: null, estoque_atual: 0, ativo: true, ncm: null, cest: null, cfop: "", origem: 0 })),
  ], [produtos, deFora, filtroLoja]);

  const visiveis = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return todos.filter(
      (p) => (situacao === "todos" || p.ativo === (situacao === "ativos")) &&
        passaEstoque(Number(p.estoque_atual), soComEstoque, busca) && (!t || p.titulo.toLowerCase().includes(t) || p.sku.toLowerCase().includes(t) || (p.codigo_barras ?? "").includes(t)),
    );
  }, [todos, busca, soComEstoque, situacao]);

  const totalUn = visiveis.reduce((s, p) => s + Number(p.estoque_atual), 0);
  const totalVenda = visiveis.reduce((s, p) => s + Number(p.estoque_atual) * Number(p.preco_venda), 0);
  const nomeLoja = (id: string) => lojas.find((l) => l.id === id)?.nome ?? "";

  const paraEtiqueta = (produtos ?? [])
    .filter((p) => selecionados.has(p.id))
    .map((p) => ({ produto_id: p.id, titulo: p.titulo, sku: p.sku, preco: Number(p.preco_venda), precoDe: p.preco_de, grade: p.grade, copias: Math.max(1, Math.round(Number(p.estoque_atual))) }));

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Cadastro de produtos</h1>
          <p className="text-sm text-muted-foreground">{visiveis.length} produtos · {totalUn} unidades · {fmtBRL(totalVenda)} em venda</p>
        </div>
        <div className="flex gap-2">
          <Exportar titulo="Cadastro de produtos" subtitulo={filtroLoja ? nomeLoja(filtroLoja) : "Todas as lojas"}
            colunas={[{ titulo: "SKU" }, { titulo: "Cód. barras" }, { titulo: "Produto" }, { titulo: "Loja" }, { titulo: "Grade" }, { titulo: "Estoque", numero: true }, { titulo: "Preço (R$)", numero: true }, { titulo: "Custo (R$)", numero: true }, { titulo: "NCM" }]}
            linhas={() => visiveis.map((p) => [p.sku, p.codigo_barras ?? "", p.titulo, nomeLoja(p.loja_id), p.grade, Number(p.estoque_atual), Number(p.preco_venda), verCusto && p.custo_unit != null ? Number(p.custo_unit) : null, p.ncm ?? ""])} />
          <Button variant="outline" onClick={() => setProdutividade(true)} title="Quantos produtos cada usuário cadastrou por dia"><BarChart3 /> Produtividade</Button>
          <Button variant="outline" disabled={selecionados.size === 0} onClick={() => setEtiquetas(true)}><Printer /> Etiquetas ({selecionados.size})</Button>
          {podeCadastrar && <Button variant="outline" onClick={() => baixarModeloProdutos().catch((e) => toast.error((e as Error).message))} title="Planilha com as colunas do cadastro de produtos"><Download /> Planilha modelo</Button>}
          {podeCadastrar && <Button variant="outline" onClick={() => setImportar(true)} disabled={!filtroLoja && lojas.length > 1} title={!filtroLoja && lojas.length > 1 ? "Escolha a loja em Loja atual" : "Cadastrar vários produtos de uma planilha"}><Upload /> Importar planilha</Button>}
          {podeCadastrar && <Button onClick={() => setNovo(true)} disabled={!filtroLoja && lojas.length > 1}><PackagePlus /> Produto avulso</Button>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Produtos de lote entram aqui pelo botão "Lançar no estoque" dentro do lote. O cadastro aparece em todos os locais; o estoque só muda com entrada ou transferência. Produto inativo some da busca do PDV, mas continua nos relatórios.</p>

      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-48">
            <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nome, SKU ou código de barras…" className="pl-8" />
          </div>
          <div className="inline-flex rounded-md border p-0.5">
            {([["ativos", "Ativos"], ["inativos", "Inativos"], ["todos", "Todos"]] as const).map(([id, nome]) => (
              <button key={id} onClick={() => { setSituacao(id); if (id !== "ativos") setSoComEstoque(false); }}
                className={cn("rounded px-2.5 py-1 text-xs font-semibold", situacao === id ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                {nome} ({todos.filter((p) => id === "todos" || p.ativo === (id === "ativos")).length})
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={soComEstoque} onChange={(e) => setSoComEstoque(e.target.checked)} className="size-4 accent-primary" /> Só com estoque
          </label>
        </div>
        {produtos == null ? (
          <Loader2 className="animate-spin text-muted-foreground" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-2 w-8">
                    <input type="checkbox" className="size-4 accent-primary" checked={visiveis.some((p) => !p.outros) && visiveis.every((p) => p.outros || selecionados.has(p.id))}
                      onChange={(e) => setSelecionados(e.target.checked ? new Set(visiveis.filter((p) => !p.outros).map((p) => p.id)) : new Set())} />
                  </th>
                  <th className="py-2 pr-2">Produto</th>
                  {!filtroLoja && <th className="py-2 pr-2">Loja</th>}
                  <th className="py-2 pr-2 text-right">Estoque</th>
                  <th className="py-2 pr-2 text-right">Preço</th>
                  {verCusto && <th className="py-2 pr-2 text-right">Custo</th>}
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {visiveis.slice(0, 500).map((p) => (
                  <tr key={p.id} className={cn("border-b last:border-0", !p.ativo && "opacity-60")}>
                    <td className="py-2 pr-2">
                      <input type="checkbox" className="size-4 accent-primary" checked={selecionados.has(p.id)} disabled={!!p.outros} title={p.outros ? "Sem estoque neste local" : undefined}
                        onChange={() => setSelecionados((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })} />
                    </td>
                    <td className="py-2 pr-2">
                      <div className="flex gap-2">
                        {p.foto_url ? <img src={p.foto_url} alt="" className="size-9 shrink-0 rounded bg-white object-contain" /> : <div className="size-9 shrink-0 rounded bg-muted" />}
                        <div>
                          <div className="font-medium leading-snug">{p.titulo}{!p.ativo && <span className="ml-1.5 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-bold text-destructive">INATIVO</span>}</div>
                          <div className="text-xs text-muted-foreground">{p.sku}{p.codigo_barras ? ` · ${p.codigo_barras}` : ""} · grade {p.grade}</div>
                          {p.outros && <div className="text-xs font-medium text-primary">{textoOutros(p.outros)}</div>}
                        </div>
                      </div>
                    </td>
                    {!filtroLoja && <td className="py-2 pr-2 text-xs">{nomeLoja(p.loja_id)}</td>}
                    <td className="py-2 pr-2 text-right font-semibold">
                      <button type="button" onClick={() => comFicha(p, setEstoque)} title="Ver e mexer no estoque" className={cn("rounded px-1 hover:bg-muted hover:underline", Number(p.estoque_atual) <= 0 && "text-destructive")}>
                        {Number(p.estoque_atual).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}
                      </button>
                    </td>
                    <td className="py-2 pr-2 text-right whitespace-nowrap">{fmtBRL(Number(p.preco_venda))}</td>
                    {verCusto && <td className="py-2 pr-2 text-right whitespace-nowrap text-muted-foreground">{p.custo_unit != null ? fmtBRL(Number(p.custo_unit)) : "—"}</td>}
                    <td className="py-2 whitespace-nowrap">
                      <Button size="icon" variant="ghost" title="Estoque: histórico, entrada, balanço, transferir e perda" disabled={abrindo === p.id} onClick={() => comFicha(p, setEstoque)}>{abrindo === p.id ? <Loader2 className="animate-spin" /> : <Boxes />}</Button>
                      {podeEstoque && <Button size="icon" variant="ghost" title="Editar produto (nome, código, grade, preço, custo)" onClick={() => comFicha(p, setEditando)}><Pencil /></Button>}
                      {podeEstoque && !p.outros && <Button size="icon" variant="ghost" title={p.ncm ? `NCM ${p.ncm}` : "Dados fiscais (sem NCM)"} onClick={() => setFiscal(p)}><FileText className={p.ncm ? "" : "text-warning"} /></Button>}
                      {podeInativar && !p.outros && (p.ativo
                        ? <Button size="icon" variant="ghost" title="Inativar produto" onClick={() => mudarAtivo(p, false)}><EyeOff /></Button>
                        : <Button size="icon" variant="ghost" title="Reativar produto" onClick={() => mudarAtivo(p, true)}><Eye /></Button>)}
                      {podeExcluir && !p.outros && (excluiveis.has(p.id)
                        ? <Button size="icon" variant="ghost" title="Excluir produto (nunca teve movimento)" onClick={() => setExcluindo(p)}><Trash2 className="text-destructive" /></Button>
                        : <Button size="icon" variant="ghost" title="Não pode excluir, já tem histórico. Use Inativar." disabled><Trash2 /></Button>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visiveis.length > 500 && <p className="py-2 text-xs text-muted-foreground">Mostrando 500 de {visiveis.length}. Use a busca para filtrar.</p>}
            {visiveis.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nenhum produto.</p>}
          </div>
        )}
      </Card>

      <Dialog open={!!excluindo} onOpenChange={(v) => !v && setExcluindo(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir produto</DialogTitle>
            <DialogDescription>{excluindo?.titulo} · {excluindo?.sku}</DialogDescription>
          </DialogHeader>
          <p className="text-sm font-semibold text-destructive">Tem certeza? Não dá para desfazer.</p>
          <p className="text-xs text-muted-foreground">Este produto foi só cadastrado: nunca teve entrada, ajuste, venda, transferência, lote nem etiqueta impressa.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setExcluindo(null)}>Cancelar</Button>
            <Button variant="destructive" onClick={() => excluindo && excluir(excluindo)}><Trash2 /> Excluir</Button>
          </div>
        </DialogContent>
      </Dialog>
      <EtiquetasDialog open={etiquetas} onOpenChange={setEtiquetas} itens={paraEtiqueta}
        onImpresso={(ids) => setExcluiveis((s) => { const n = new Set(s); ids.forEach((id) => n.delete(id)); return n; })} loja={filtroLoja ? nomeLoja(filtroLoja) : undefined} />
      {fiscal && <FiscalDialog produto={fiscal} podeEmMassa={gestor} onClose={() => setFiscal(null)} onFeito={carregar} />}
      {editando && (
        <EditarProdutoDialog
          produto={editando}
          outros={(produtos ?? []).filter((x) => x.loja_id === editando.loja_id && x.ativo)}
          podePreco={role === "admin" || podeAcao("produtos.alterar_preco")}
          verCusto={verCusto}
          onClose={() => setEditando(null)}
          onFeito={carregar}
        />
      )}
      {estoque && (
        <EstoqueProdutoDialog key={estoque.id} produto={estoque} podeInativar={podeInativar} podeAjustar={ajustar} podeEntrada={ajustar || podeCadastrar} podeTransferir={podeEstoque && podeTela("pdv.transferencias") && (!lojas.find((l) => l.id === estoque.loja_id)?.deposito || podeAcao("produtos.enviar_deposito"))}
          verCusto={verCusto} onClose={() => setEstoque(null)} onFeito={carregar} />
      )}
      {produtividade && <ProdutividadeCadastroDialog onClose={() => setProdutividade(false)} />}
      {importar && (filtroLoja ?? lojas[0]?.id) && (
        <ImportarProdutosDialog lojaId={(filtroLoja ?? lojas[0]?.id)!} lojaNome={nomeLoja(filtroLoja ?? lojas[0]?.id)} onClose={() => setImportar(false)} onFeito={carregar} />
      )}
      {novo && filtroLoja !== undefined && <NovoProdutoDialog lojaId={filtroLoja ?? lojas[0]?.id} onClose={() => setNovo(false)} onFeito={carregar} />}
    </div>
  );
}

interface CadastroExistente {
  id: string; sku: string; titulo: string; codigo_barras: string | null; estoque_atual: number; preco_venda: number; ml_link: string | null; loja_id: string;
  /** nome do local quando a ficha é de outra loja/depósito */
  local?: string | null;
}

function NovoProdutoDialog({ lojaId, onClose, onFeito }: { lojaId?: string; onClose: () => void; onFeito: () => void }) {
  const [titulo, setTitulo] = useState("");
  const [preco, setPreco] = useState("");
  const [qtd, setQtd] = useState("1");
  const [ean, setEan] = useState("");
  const [custo, setCusto] = useState("");
  const [grade, setGrade] = useState("A");
  // categoria obrigatória; se ela pede campos (número, cor, voltagem…), o cadastro vira lista de variações
  const { lista: listaCampos } = useCamposCategoria();
  const [categoria, setCategoria] = useState("");
  const campos = camposDaCategoria(listaCampos, categoria);
  const comVariacoes = campos.length > 0;
  const [variacoes, setVariacoes] = useState<Variacao[]>([variacaoVazia()]);
  /** Anúncio do Mercado Livre escolhido na busca (preenche nome, preço e código; grava foto, marca e link). */
  const [ml, setMl] = useState<Candidato | null>(null);
  function usarML(c: Candidato | null) {
    setMl(c);
    if (!c) return;
    setTitulo(limparNomeProduto(c.titulo));
    if (c.preco != null) setPreco(String(c.preco).replace(".", ","));
    if (c.gtin && !ean) setEan(c.gtin.replace(/\D/g, ""));
  }
  /** Nome parecido com outro produto: só cadastra se a pessoa disser POR QUE é outro produto (fica gravado). */
  const [motivoOutro, setMotivoOutro] = useState("");
  const [motivoTexto, setMotivoTexto] = useState("");
  const motivoFinal = motivoOutro === "Outro motivo" ? motivoTexto.trim() : motivoOutro;
  const confirmoOutro = !!motivoFinal;
  const [salvando, setSalvando] = useState(false);
  // Trava de duplicado (cadastro único): produtos ativos de todos os locais, um por cadastro (de preferência a ficha desta loja)
  const [existentes, setExistentes] = useState<CadastroExistente[]>([]);
  useEffect(() => {
    if (!lojaId) return;
    fetchAllRows<CadastroExistente & { catalogo_id: string; lojas: { nome: string } | null }>(() =>
      supabase.from("produtos").select("id, sku, titulo, codigo_barras, estoque_atual, preco_venda, ml_link, loja_id, catalogo_id, lojas(nome)").eq("ativo", true).order("id"),
    ).then((todos) => {
      const porCadastro = new Map<string, CadastroExistente>();
      for (const p of todos) {
        const atual = porCadastro.get(p.catalogo_id);
        if (!atual || (p.loja_id === lojaId && atual.loja_id !== lojaId)) porCadastro.set(p.catalogo_id, { ...p, local: p.loja_id === lojaId ? null : p.lojas?.nome ?? "outro local" });
      }
      setExistentes([...porCadastro.values()]);
    }).catch(() => setExistentes([]));
  }, [lojaId]);
  const desteLocal = existentes.filter((x) => !x.local);
  // com variações: confere cada nome final (ex.: "Tênis Puma 40 Preto") contra o que já existe nesta loja
  const repetidasVar = comVariacoes && titulo.trim()
    ? variacoes.map((v) => ({ nome: nomeComVariacao(titulo, campos, v.atributos), dup: acharDuplicado(desteLocal, { titulo: nomeComVariacao(titulo, campos, v.atributos), codigo_barras: v.codigo_barras }) })).filter((x) => x.dup)
    : [];
  const faltamVar = comVariacoes ? [...new Set(variacoes.flatMap((v) => camposFaltando(campos, v.atributos)))] : [];
  const achado = !comVariacoes && (titulo.trim() || ean) ? acharDuplicado(desteLocal, { titulo, codigo_barras: ean }) : null;
  // igual a um cadastro de OUTRO local: não é repetido, cria só a ficha desta loja ligada a ele
  const achadoFora = !comVariacoes && !achado && (titulo.trim() || ean) ? acharDuplicado(existentes.filter((x) => x.local), { titulo, codigo_barras: ean }) : null;
  const parecidos = !comVariacoes && !achado && !achadoFora ? acharParecidos(existentes, { titulo, codigo_barras: ean, ml_link: ml?.link ?? null }) : [];
  useEffect(() => { setMotivoOutro(""); setMotivoTexto(""); }, [titulo]);

  async function entradaNoExistente(alvo?: { id: string; sku: string }) {
    const item = alvo ?? achado?.item;
    if (!item) return;
    const q = lerNumero(qtd) ?? 0;
    if (!(q > 0)) return toast.error("Informe a quantidade para dar entrada.");
    setSalvando(true);
    const { data, error } = await supabase.rpc("movimentar_estoque", { _produto_id: item.id, _tipo: "entrada", _quantidade: q, _motivo: "Entrada no produto já cadastrado (evitado duplicado)" });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Entrada feita em ${item.sku}. Estoque agora: ${data}`);
    onFeito();
    onClose();
  }

  /** Parecido de outro local: cria a ficha desta loja com o MESMO cadastro (nome igual = o banco liga sozinho). */
  async function usarCadastro(alvo: CadastroExistente) {
    if (!lojaId) return;
    setSalvando(true);
    const { error } = await supabase.rpc("criar_produto", {
      _loja_id: lojaId, _titulo: alvo.titulo, _preco: Number(alvo.preco_venda), _quantidade: lerNumero(qtd) ?? 0,
      _codigo_barras: alvo.codigo_barras, _custo: custo ? lerNumero(custo) : null, _grade: grade, _forma: "avulso",
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Ficha criada nesta loja com o cadastro de ${alvo.local} (${alvo.sku}).`);
    onFeito();
    onClose();
  }

  async function salvarVariacoes() {
    if (!lojaId) return;
    if (!titulo.trim()) return toast.error("Informe o nome do produto (sem o número/cor).");
    if (faltamVar.length) return toast.error(`Preencha ${faltamVar.join(", ")} de todas as variações.`);
    if (repetidasVar.length) return toast.error(`Já cadastrado nesta loja: ${repetidasVar[0].dup!.item.sku} · ${repetidasVar[0].dup!.item.titulo}.`);
    const nomes = variacoes.map((v) => normalizarNome(nomeComVariacao(titulo, campos, v.atributos)));
    if (new Set(nomes).size < nomes.length) return toast.error("Tem duas variações iguais. Mude o número/cor de uma delas.");
    setSalvando(true);
    const { data, error } = await supabase.rpc("criar_produto_variacoes", {
      _loja_id: lojaId, _nome: limparNomeProduto(titulo), _categoria: categoria, _preco: lerNumero(preco),
      _variacoes: variacoes.map((v) => ({ atributos: v.atributos, quantidade: lerNumero(v.quantidade) ?? 0, codigo_barras: v.codigo_barras || null })),
      _custo: custo ? lerNumero(custo) : null, _grade: grade, _marca: ml?.marca ?? null, _foto_url: ml?.foto ?? null, _ml_link: ml?.link ?? null,
      _preco_de: ml?.preco_original != null && ml.preco_original > (ml.preco ?? 0) ? ml.preco_original : null,
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    const r = data as { quantidade: number; skus: string[] };
    toast.success(r.quantidade > 1 ? `${r.quantidade} variações cadastradas: ${r.skus.join(", ")}.` : `Produto cadastrado (${r.skus[0]}).`);
    onFeito();
    onClose();
  }

  async function salvar() {
    if (!lojaId) return toast.error("Escolha uma loja no menu.");
    if (!categoria) return toast.error("Escolha a categoria do produto.");
    if (comVariacoes) return salvarVariacoes();
    if (achado) return toast.error(`Produto já cadastrado (${achado.item.sku}). Dê entrada no existente ou mude o nome.`);
    if (parecidos.length && !confirmoOutro) return toast.error("Existe produto parecido. Dê entrada nele ou diga por que é outro produto.");
    setSalvando(true);
    const { error } = await supabase.rpc("criar_produto", {
      _loja_id: lojaId, _titulo: limparNomeProduto(titulo), _preco: lerNumero(preco), _quantidade: lerNumero(qtd) ?? 0,
      _codigo_barras: ean || null, _categoria: categoria, _custo: custo ? lerNumero(custo) : null, _grade: grade,
      _forma: "avulso", _marca: ml?.marca ?? null, _foto_url: ml?.foto ?? null, _ml_link: ml?.link ?? null,
      _preco_de: ml?.preco_original != null && ml.preco_original > (ml.preco ?? 0) ? ml.preco_original : null,
      _motivo_parecido: parecidos.length ? `${motivoFinal} (parecido com ${parecidos.map((x) => x.sku).join(", ")})` : null,
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(achadoFora ? `Ficha criada com o cadastro de ${achadoFora.item.local} (mesmo nome e preço).` : "Produto cadastrado.");
    onFeito();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Produto avulso</DialogTitle>
          <DialogDescription>Item que não veio de lote (ex.: acessório comprado à parte). Busque no Mercado Livre pelo link, nome ou código, ou preencha à mão.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <BuscaMLAvulso escolhido={ml} onEscolher={usarML} />
          <div><Label>Nome{comVariacoes && <span className="text-xs font-normal text-muted-foreground"> (sem {campos.map((c) => c.nome.toLowerCase()).join("/")}: isso vai nas variações)</span>}</Label><Input value={titulo} onChange={(e) => setTitulo(e.target.value)} onBlur={() => setTitulo(limparNomeProduto(titulo))} /></div>
          <div>
            <Label>Categoria <span className="text-destructive">*</span></Label>
            <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className={cn("h-9 w-full rounded-md border bg-background px-2 text-sm", !categoria && "border-destructive/60")}>
              <option value="">Escolha…</option>
              {categoriasParaEscolher(listaCampos).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {comVariacoes && <ListaVariacoes nome={titulo} campos={campos} variacoes={variacoes} onChange={setVariacoes} />}
          {repetidasVar.length > 0 && (
            <div className="rounded-md border border-destructive bg-destructive/10 p-2 text-xs text-destructive">
              ⛔ Já cadastrado nesta loja: {repetidasVar.map((x) => `${x.dup!.item.sku} · ${x.dup!.item.titulo}`).join(" | ")}. Dê entrada no existente (Estoque) ou mude a variação.
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <div><Label>Preço (R$)</Label><Input value={preco} onChange={(e) => setPreco(e.target.value)} inputMode="decimal" /></div>
            {!comVariacoes && <div><Label>Quantidade</Label><Input value={qtd} onChange={(e) => setQtd(e.target.value)} inputMode="decimal" /></div>}
            <CampoCusto custo={custo} onCusto={setCusto} preco={preco} />
            <div>
              <Label>Grade</Label>
              <select value={grade} onChange={(e) => setGrade(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {["A", "B", "C", "D"].map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
          </div>
          {parecidos.length > 0 && (
            <div className="space-y-2 rounded-md border border-warning bg-warning/15 p-2 text-sm">
              <div className="font-semibold">⚠️ Já existe produto parecido no cadastro. Não é o mesmo?</div>
              <ul className="space-y-1">
                {parecidos.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-2 text-xs">
                    <span><b>{x.titulo}</b> · {x.sku} · {x.local ? <>está em <b>{x.local}</b></> : <>estoque {Number(x.estoque_atual)}</>}</span>
                    {x.local
                      ? <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => usarCadastro(x)} disabled={salvando}>Usar este cadastro</Button>
                      : <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => entradaNoExistente(x)} disabled={salvando}>Dar entrada neste</Button>}
                  </li>
                ))}
              </ul>
              <div className="space-y-1 border-t border-warning/40 pt-2">
                <div className="text-xs font-medium">É outro produto? Diga o porquê para cadastrar (fica registrado com o seu nome):</div>
                <div className="flex flex-wrap gap-1">
                  {MOTIVOS_OUTRO_PRODUTO.map((m) => (
                    <button key={m} type="button" onClick={() => setMotivoOutro(motivoOutro === m ? "" : m)}
                      className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", motivoOutro === m ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted")}>{m}</button>
                  ))}
                </div>
                {motivoOutro === "Outro motivo" && <Input value={motivoTexto} onChange={(e) => setMotivoTexto(e.target.value)} placeholder="Escreva o motivo" className="h-8 text-xs" autoFocus />}
              </div>
            </div>
          )}
          {achadoFora && (
            <div className="rounded-md border border-primary bg-primary/10 p-2 text-xs">
              <div className="font-semibold">Este produto já existe no cadastro único ({achadoFora.item.local} · {achadoFora.item.sku}).</div>
              Ao cadastrar, cria só a ficha desta loja, com o mesmo nome e preço ({fmtBRL(Number(achadoFora.item.preco_venda))}). Não vira repetido.
            </div>
          )}
          {achado && (
            <div className="space-y-2 rounded-md border border-destructive bg-destructive/10 p-2 text-sm">
              <div className="font-semibold text-destructive">⛔ Produto já cadastrado nesta loja ({TEXTO_MOTIVO[achado.motivo]})</div>
              <div className="text-xs">{achado.item.sku} · {achado.item.titulo} · estoque {Number(achado.item.estoque_atual)}</div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" onClick={() => entradaNoExistente()} disabled={salvando}>Dar entrada de {lerNumero(qtd) ?? 0} no existente</Button>
                <span className="text-xs text-muted-foreground">{achado.motivo === "nome" ? "ou mude o nome, se for outro produto." : "ou confira o código de barras."}</span>
              </div>
            </div>
          )}
          {!comVariacoes && <div>
            <Label>Código de barras (opcional)</Label>
            <div className="flex gap-2">
              <Input value={ean} onChange={(e) => setEan(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="Bipe, digite ou use a câmera" />
              <BotaoCamera rotulo="Câmera" onLido={(c) => setEan(c.replace(/\D/g, ""))} />
            </div>
          </div>}
          <Button onClick={salvar} disabled={salvando || !!achado || !categoria || repetidasVar.length > 0 || faltamVar.length > 0 || (parecidos.length > 0 && !confirmoOutro)} className="w-full">
            {salvando ? <Loader2 className="animate-spin" /> : comVariacoes && variacoes.length > 1 ? `Cadastrar ${variacoes.length} variações` : "Cadastrar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Editar produto do cadastro: nome, código de barras, grade, preço (com permissão) e custo. Estoque só por "Movimentar estoque". */
function EditarProdutoDialog({ produto, outros, podePreco, verCusto, onClose, onFeito }: {
  produto: Produto; outros: Produto[]; podePreco: boolean; verCusto: boolean; onClose: () => void; onFeito: () => void;
}) {
  const [titulo, setTitulo] = useState(produto.titulo);
  const [ean, setEan] = useState(produto.codigo_barras ?? "");
  const [grade, setGrade] = useState(produto.grade || "A");
  const [preco, setPreco] = useState(String(Number(produto.preco_venda)));
  const [custo, setCusto] = useState(produto.custo_unit != null ? String(Number(produto.custo_unit)) : "");
  // como no PrecificaLote: preço de venda = preço ML − desconto % (muda um, recalcula o outro)
  const [precoML, setPrecoML] = useState(produto.preco_de != null ? String(Number(produto.preco_de)) : "");
  const descDe = (p: number | null, ml: number | null) => (p != null && ml ? String(Math.round((1 - p / ml) * 1000) / 10) : "");
  const [desc, setDesc] = useState(descDe(Number(produto.preco_venda), produto.preco_de != null ? Number(produto.preco_de) : null));
  const [salvando, setSalvando] = useState(false);
  // categoria e campos (número, cor, voltagem…): obrigatórios ao editar, valem para todos os locais do mesmo cadastro
  const { lista: listaCampos } = useCamposCategoria();
  const [categoria, setCategoria] = useState(produto.categoria ?? "");
  const [atributos, setAtributos] = useState<Atributos>({});
  const [atrOriginal, setAtrOriginal] = useState<string>("{}");
  useEffect(() => {
    supabase.from("produtos").select("catalogo(atributos)").eq("id", produto.id).maybeSingle().then(({ data }) => {
      const a = ((data as { catalogo: { atributos: Atributos } | null } | null)?.catalogo?.atributos ?? {}) as Atributos;
      setAtributos(a); setAtrOriginal(JSON.stringify(a));
    });
  }, [produto.id]);
  const campos = camposDaCategoria(listaCampos, categoria);
  const faltam = camposFaltando(campos, atributos);
  // completar foto/marca/link pelo Mercado Livre (produto cadastrado sem foto)
  const [buscarML, setBuscarML] = useState(false);
  const [ml, setMl] = useState<Candidato | null>(null);
  function usarML(c: Candidato | null) {
    setMl(c);
    if (c?.gtin && !ean) setEan(c.gtin.replace(/\D/g, ""));
  }
  function mudarPreco(v: string) {
    setPreco(v);
    setDesc(descDe(lerNumero(v), lerNumero(precoML)));
  }
  /** Desconto % ou preço ML mudou: recalcula só o preço de venda (o custo não muda). */
  function aplicarDesconto(ml: string, d: string) {
    const m = lerNumero(ml);
    const n = lerNumero(d);
    if (!m || n == null) return;
    const novo = String(Math.round(m * (100 - n)) / 100);
    setPreco(novo);
  }
  const achado = acharDuplicado(outros, { titulo, codigo_barras: ean }, (x) => x.id === produto.id);
  const parecidos = !achado && titulo.trim() !== produto.titulo ? acharParecidos(outros, { titulo }, (x) => x.id === produto.id) : [];

  async function salvar() {
    if (!titulo.trim()) return toast.error("Informe o nome.");
    if (faltam.length) return toast.error(`Preencha ${faltam.join(", ")} (a categoria ${categoria} pede).`);
    if (achado) return toast.error(`Já existe outro produto com ${TEXTO_MOTIVO[achado.motivo]} (${achado.item.sku}).`);
    const p = lerNumero(preco);
    if (p == null || p < 0) return toast.error("Preço inválido.");
    const patch: Record<string, unknown> = {
      titulo: limparNomeProduto(titulo),
      codigo_barras: ean.replace(/\D/g, "") || null,
      grade,
    };
    if (podePreco && p !== Number(produto.preco_venda)) patch.preco_venda = p;
    const de = precoML.trim() ? lerNumero(precoML) : null;
    if (podePreco && de !== (produto.preco_de != null ? Number(produto.preco_de) : null)) patch.preco_de = de;
    if (verCusto) patch.custo_unit = custo.trim() ? lerNumero(custo) : null;
    if (ml) {
      if (ml.foto) patch.foto_url = ml.foto;
      if (ml.link) patch.ml_link = ml.link;
      if (ml.marca) patch.marca = ml.marca;
    }
    setSalvando(true);
    const { error } = await supabase.from("produtos").update(patch).eq("id", produto.id);
    if (error) { setSalvando(false); return toast.error("Não foi possível salvar: " + error.message); }
    if (categoria !== (produto.categoria ?? "") || JSON.stringify(atributos) !== atrOriginal) {
      const limpos = Object.fromEntries(Object.entries(atributos).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
      const r = await supabase.rpc("definir_atributos", { _produto: produto.id, _categoria: categoria, _atributos: limpos });
      if (r.error) { setSalvando(false); return toast.error("Nome salvo, mas a categoria/campos não: " + r.error.message); }
    }
    setSalvando(false);
    toast.success("Produto atualizado.");
    onFeito();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Editar produto</DialogTitle>
          <DialogDescription>{produto.sku} · estoque {Number(produto.estoque_atual)} (estoque se corrige em "Movimentar estoque")</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-md border p-2">
            {(ml?.foto ?? produto.foto_url) ? <img src={ml?.foto ?? produto.foto_url ?? ""} alt="" className="size-14 shrink-0 rounded bg-white object-contain" /> : <div className="grid size-14 shrink-0 place-items-center rounded bg-muted text-[10px] text-muted-foreground">sem foto</div>}
            <div className="flex-1 text-xs text-muted-foreground">{ml ? "Foto, marca e link do anúncio entram ao salvar." : produto.foto_url ? "Foto do produto." : "Produto sem foto: busque no Mercado Livre para completar."}</div>
            {!buscarML && <Button type="button" size="sm" variant="outline" onClick={() => setBuscarML(true)}>Buscar no ML</Button>}
          </div>
          {buscarML && (
            <div className="space-y-1">
              <BuscaMLAvulso escolhido={ml} onEscolher={usarML} />
              {ml && ml.titulo !== titulo && <Button type="button" size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => setTitulo(limparNomeProduto(ml.titulo))}>Usar o nome do anúncio</Button>}
            </div>
          )}
          <div><Label>Nome</Label><Input value={titulo} onChange={(e) => setTitulo(e.target.value)} onBlur={() => setTitulo(limparNomeProduto(titulo))} autoFocus /></div>
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <Label>Categoria</Label>
              <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Sem categoria</option>
                {categoriasParaEscolher(listaCampos, produto.categoria).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <ListasDeOpcoes campos={campos} />
            <CamposAtributos campos={campos} valor={atributos} onChange={setAtributos} />
          </div>
          {faltam.length > 0 && <p className="text-xs text-destructive">A categoria pede: {faltam.join(", ")}. Preencha para salvar.</p>}
          {achado && (
            <div className="rounded-md border border-destructive bg-destructive/10 p-2 text-sm text-destructive">
              ⛔ Já existe outro produto com {TEXTO_MOTIVO[achado.motivo]}: {achado.item.sku} · {achado.item.titulo}.
            </div>
          )}
          {parecidos.length > 0 && (
            <div className="rounded-md bg-warning/15 p-2 text-xs">
              ⚠️ Parecido com: {parecidos.map((x) => `${x.titulo} (${x.sku})`).join(" · ")}. Confira se não é o mesmo produto.
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Código de barras</Label>
              <div className="flex gap-1">
                <Input value={ean} onChange={(e) => setEan(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
                <BotaoCamera rotulo="" onLido={(c) => setEan(c.replace(/\D/g, ""))} />
              </div>
            </div>
            <div>
              <Label>Grade</Label>
              <select value={grade} onChange={(e) => setGrade(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {Array.from(new Set(["A", "B", "C", "D", produto.grade || "A"])).map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            </div>
            <div>
              <Label>Preço ML (R$) — "De" da etiqueta</Label>
              <Input value={precoML} onChange={(e) => { setPrecoML(e.target.value); aplicarDesconto(e.target.value, desc); }} inputMode="decimal" disabled={!podePreco} placeholder="opcional" />
            </div>
            <div>
              <Label>Desconto %</Label>
              <Input value={desc} onChange={(e) => { setDesc(e.target.value); aplicarDesconto(precoML, e.target.value); }} inputMode="decimal" disabled={!podePreco || !lerNumero(precoML)} placeholder="%" title="Preço de venda = preço ML menos este desconto" />
            </div>
            <div className="col-span-2">
              <Label>Preço de venda (R$) — "Por" da etiqueta</Label>
              <Input value={preco} onChange={(e) => mudarPreco(e.target.value)} inputMode="decimal" className="font-semibold" disabled={!podePreco} title={podePreco ? undefined : "Sem permissão para alterar preço"} />
            </div>
            {verCusto && <p className="col-span-2 border-t pt-2 text-xs text-muted-foreground">Custo (só controle interno: não sai na etiqueta e não muda o preço de venda)</p>}
            {verCusto && <CampoCusto custo={custo} onCusto={setCusto} preco={preco} />}
          </div>
          {!podePreco && <p className="text-xs text-muted-foreground">Preço travado: seu usuário não tem a permissão "Alterar preço de venda".</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancelar</Button>
            <Button onClick={salvar} disabled={salvando || !!achado || faltam.length > 0}>{salvando ? <Loader2 className="animate-spin" /> : "Salvar"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

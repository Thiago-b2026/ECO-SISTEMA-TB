// "Possíveis repetidos": pares de cadastros da loja que parecem o mesmo produto escrito diferente.
//  - Juntar: escolhe qual cadastro fica; o estoque do outro passa para ele (balanço com histórico nos dois) e o outro é inativado.
//    As vendas antigas continuam no cadastro antigo. Banco: juntar_produtos.
//  - Não são o mesmo: o par não aparece mais (produtos_nao_repetidos).
//  - Entre lojas (cadastro único): o mesmo produto com cadastros diferentes em locais diferentes → "Mesmo produto" liga os dois
//    ao mesmo cadastro (vincular_catalogo): nome e preço do escolhido; estoque e SKU de cada loja não mudam.
// Cada cadastro mostra quem cadastrou, quando, de onde veio (lote, avulso, planilha) e em que local está o estoque.
import { useEffect, useMemo, useState } from "react";
import { Combine, Link2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { paresRepetidos, TEXTO_PARECIDO } from "@/lib/duplicados";
import { fmtBRL, fmtDateOnly } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface P {
  id: string; sku: string; titulo: string; codigo_barras: string | null; estoque_atual: number; preco_venda: number; ml_link: string | null; foto_url: string | null;
  created_at: string; created_by: string | null; cadastro_origem: string | null; loja_id: string; catalogo_id: string;
  lotes: { nome: string } | null; lojas: { nome: string } | null;
}
const ORIGEM: Record<string, string> = { avulso: "avulso", planilha: "planilha", lote: "lote" };
const fmtQtd = (n: number) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const chave = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function RepetidosDialog({ lojaId, nomeLoja, podeJuntar, onClose, onFeito }: {
  lojaId: string; nomeLoja: string; podeJuntar: boolean; onClose: () => void; onFeito: () => void;
}) {
  /** "loja" = repetidos dentro desta loja (Juntar); "entre" = o mesmo produto com cadastros diferentes em locais diferentes (ligar) */
  const [modo, setModo] = useState<"loja" | "entre">("loja");
  const [produtos, setProdutos] = useState<P[] | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [ignorados, setIgnorados] = useState<Set<string>>(new Set());
  /** par → id do cadastro que FICA */
  const [fica, setFica] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function carregar() {
    try {
      setProdutos(null);
      const ps = await fetchAllRows<P>(() => {
        const q = supabase.from("produtos")
          .select("id, sku, titulo, codigo_barras, estoque_atual, preco_venda, ml_link, foto_url, created_at, created_by, cadastro_origem, loja_id, catalogo_id, lotes(nome), lojas(nome)")
          .eq("ativo", true).order("id");
        return modo === "loja" ? q.eq("loja_id", lojaId) : q;
      });
      const ids = [...new Set(ps.map((p) => p.created_by).filter(Boolean))] as string[];
      if (ids.length) {
        const { data: pf } = await supabase.from("profiles").select("id, nome").in("id", ids);
        setNomes(Object.fromEntries(((pf ?? []) as { id: string; nome: string | null }[]).map((x) => [x.id, x.nome ?? "—"])));
      }
      const { data } = await supabase.from("produtos_nao_repetidos").select("a, b");
      setIgnorados(new Set(((data ?? []) as { a: string; b: string }[]).map((x) => chave(x.a, x.b))));
      setProdutos(ps);
    } catch (e) {
      toast.error("Não foi possível carregar: " + (e as Error).message);
      setProdutos([]);
    }
  }
  useEffect(() => { void carregar(); }, [lojaId, modo]);

  // entre lojas: só pares de locais diferentes, com cadastros diferentes, e pelo menos um deles nesta loja
  const pares = useMemo(() => (produtos
    ? paresRepetidos(produtos, { iguais: modo === "entre" }).filter((p) => !ignorados.has(chave(p.a.id, p.b.id)) && (modo === "loja"
      || (p.a.loja_id !== p.b.loja_id && p.a.catalogo_id !== p.b.catalogo_id && (p.a.loja_id === lojaId || p.b.loja_id === lojaId))))
    : null), [produtos, ignorados, modo, lojaId]);
  // fica, sem escolha: o que tem mais estoque; empate, o mais antigo
  const ficaDe = (a: P, b: P) => fica[chave(a.id, b.id)] ?? (Number(a.estoque_atual) !== Number(b.estoque_atual)
    ? (Number(a.estoque_atual) > Number(b.estoque_atual) ? a.id : b.id) : (a.created_at <= b.created_at ? a.id : b.id));

  async function juntar(a: P, b: P) {
    const f = ficaDe(a, b) === a.id ? a : b;
    const s = f === a ? b : a;
    if (!window.confirm(`Juntar?\n\nFICA: ${f.sku} · ${f.titulo}\nSAI: ${s.sku} · ${s.titulo}\n\nAs ${fmtQtd(Number(s.estoque_atual))} unidade(s) de ${s.sku} passam para ${f.sku} e ${s.sku} é inativado. As vendas antigas continuam no histórico de ${s.sku}.`)) return;
    setOcupado(chave(a.id, b.id));
    const { data, error } = await supabase.rpc("juntar_produtos", { _fica: f.id, _sai: s.id });
    setOcupado(null);
    if (error) return toast.error(error.message);
    toast.success(`Juntado. ${f.sku} agora tem ${fmtQtd(Number(data))} em estoque.`);
    onFeito();
    void carregar();
  }

  /** Entre lojas: liga o cadastro que SAI ao cadastro que FICA (nome, preço, foto do que fica). */
  async function ligar(a: P, b: P) {
    const f = ficaDe(a, b) === a.id ? a : b;
    const s = f === a ? b : a;
    if (!window.confirm(`Mesmo produto?\n\nCADASTRO QUE FICA: ${f.titulo} · ${fmtBRL(Number(f.preco_venda))} (${f.lojas?.nome})\nPASSA A USAR ELE: ${s.titulo} · ${fmtBRL(Number(s.preco_venda))} (${s.lojas?.nome})\n\nO nome e o preço de ${s.lojas?.nome} passam a ser os do cadastro que fica. O estoque, o SKU e o histórico de cada loja não mudam.`)) return;
    setOcupado(chave(a.id, b.id));
    const { error } = await supabase.rpc("vincular_catalogo", { _produto: s.id, _ao: f.id });
    setOcupado(null);
    if (error) return toast.error(error.message);
    toast.success("Ligados ao mesmo cadastro.");
    onFeito();
    void carregar();
  }

  async function naoSao(a: P, b: P) {
    const [x, y] = a.id < b.id ? [a.id, b.id] : [b.id, a.id];
    setOcupado(chave(a.id, b.id));
    const { error } = await supabase.from("produtos_nao_repetidos").insert({ a: x, b: y });
    setOcupado(null);
    if (error) return toast.error(error.message);
    setIgnorados((s) => new Set(s).add(chave(a.id, b.id)));
  }

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Possíveis repetidos · {nomeLoja}</DialogTitle>
          <div className="inline-flex w-fit rounded-md border p-0.5 text-sm">
            {([["loja", "Nesta loja"], ["entre", "Entre os locais"]] as const).map(([m, t]) => (
              <button key={m} type="button" onClick={() => setModo(m)}
                className={cn("rounded px-3 py-1 font-semibold", modo === m ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>{t}</button>
            ))}
          </div>
          <DialogDescription>
            {modo === "loja" ? <>
              Cadastros desta loja que parecem o mesmo produto escrito diferente. Escolha qual <b>fica</b> e clique em <b>Juntar</b>: o estoque do outro passa para ele,
              com registro no histórico, e o outro é inativado. Se forem produtos diferentes, clique em <b>Não são o mesmo</b>.
            </> : <>
              O mesmo produto cadastrado de jeitos diferentes em locais diferentes (esta loja × Depósito e outras lojas). <b>Mesmo produto</b> liga os dois
              ao cadastro que <b>fica</b> (nome e preço dele); o estoque de cada local continua no seu lugar.
            </>}
          </DialogDescription>
        </DialogHeader>
        {pares == null ? <Loader2 className="animate-spin text-muted-foreground" /> : pares.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nenhum cadastro repetido encontrado. 🎉</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{pares.length} par(es) para conferir.</p>
            <ul className="space-y-2">
              {pares.map(({ a, b, forte, motivo }) => {
                const k = chave(a.id, b.id);
                const idFica = ficaDe(a, b);
                return (
                  <li key={k} className="rounded-md border p-2">
                    <div className={cn("mb-1 text-xs font-semibold", forte ? "text-success" : "text-muted-foreground")}>{TEXTO_PARECIDO[motivo]}</div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {[a, b].map((p) => (
                        <label key={p.id} className={cn("flex cursor-pointer gap-2 rounded border p-2 text-sm", idFica === p.id ? "border-success bg-success/10" : "opacity-80 hover:bg-muted/50")}>
                          <input type="radio" name={k} className="mt-1 size-4 accent-primary" checked={idFica === p.id} disabled={!podeJuntar}
                            onChange={() => setFica((f) => ({ ...f, [k]: p.id }))} />
                          {p.foto_url ? <img src={p.foto_url} alt="" className="size-10 shrink-0 rounded bg-white object-contain" /> : <div className="size-10 shrink-0 rounded bg-muted" />}
                          <span className="min-w-0">
                            <span className="block font-medium leading-snug">{p.titulo}</span>
                            <span className="block text-xs text-muted-foreground">
                              {p.sku} · {fmtBRL(Number(p.preco_venda))} · estoque <b className="text-foreground">{fmtQtd(Number(p.estoque_atual))}</b> em <b className="text-foreground">{p.lojas?.nome ?? "—"}</b>
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              Cadastrado por <b className="text-foreground">{p.created_by ? nomes[p.created_by] ?? "—" : "sistema"}</b> em {fmtDateOnly(p.created_at)}
                              {" · "}{p.lotes?.nome ? <>lote <b className="text-foreground">{p.lotes.nome}</b></> : ORIGEM[p.cadastro_origem ?? ""] ?? "avulso"}
                            </span>
                            {podeJuntar && <span className={cn("text-xs font-bold", idFica === p.id ? "text-success" : "text-destructive")}>{idFica === p.id ? (modo === "loja" ? "FICA" : "CADASTRO QUE FICA") : modo === "loja" ? "SAI (inativa)" : "PASSA A USAR O OUTRO"}</span>}
                          </span>
                        </label>
                      ))}
                    </div>
                    <div className="mt-2 flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="outline" disabled={ocupado === k} onClick={() => naoSao(a, b)}><X /> Não são o mesmo</Button>
                      {podeJuntar && modo === "loja" && <Button size="sm" disabled={ocupado === k} onClick={() => juntar(a, b)}>{ocupado === k ? <Loader2 className="animate-spin" /> : <Combine />} Juntar</Button>}
                      {podeJuntar && modo === "entre" && <Button size="sm" disabled={ocupado === k} onClick={() => ligar(a, b)}>{ocupado === k ? <Loader2 className="animate-spin" /> : <Link2 />} Mesmo produto</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {!podeJuntar && pares && pares.length > 0 && (
          <p className="text-xs text-muted-foreground">Para juntar, peça ao administrador as permissões "Inativar e reativar produto" e "Ajustar estoque".</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

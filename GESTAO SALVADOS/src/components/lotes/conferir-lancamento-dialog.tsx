// Conferência antes de lançar o lote no estoque: itens com nome PARECIDO a um produto que já existe na loja
// (mesmo anúncio, mesmo código de modelo ou quase as mesmas palavras). A pessoa escolhe "somar neste" ou "criar novo".
// Nome idêntico ou mesmo código de barras o banco já soma sozinho e não aparece aqui.
import { useState } from "react";
import { Loader2, PackageCheck } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetch-all";
import { acharDuplicado, indiceParecidos, TEXTO_PARECIDO, type Parecido } from "@/lib/duplicados";
import { fmtBRL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface ProdutoLoja {
  id: string; sku: string; titulo: string; codigo_barras: string | null; estoque_atual: number; preco_venda: number; ml_link: string | null; foto_url: string | null;
  loja_id?: string; catalogo_id?: string;
  /** nome do local quando o cadastro está em OUTRA loja/depósito (usar = criar a ficha aqui, com o mesmo cadastro) */
  outro_local?: string | null;
}
export interface ItemLancar { id: string; titulo: string; codigo_barras: string | null; ml_link: string | null; quantidade: number; preco_venda: number | null; foto_url: string | null }
export interface Conferencia { item: ItemLancar; opcoes: Parecido<ProdutoLoja>[] }

/**
 * Cadastro único: compara com os produtos ativos de TODOS os locais (um por cadastro, de preferência a ficha desta loja).
 * Igual (nome ou código de barras) o banco já resolve sozinho; parecido vai para a conferência.
 */
export async function montarConferencia(lojaId: string, itens: ItemLancar[]): Promise<Conferencia[]> {
  const todos = await fetchAllRows<ProdutoLoja & { lojas: { nome: string } | null }>(() => supabase.from("produtos")
    .select("id, sku, titulo, codigo_barras, estoque_atual, preco_venda, ml_link, foto_url, loja_id, catalogo_id, lojas(nome)").eq("ativo", true).order("id"));
  const porCadastro = new Map<string, ProdutoLoja>();
  for (const p of todos) {
    const k = p.catalogo_id ?? p.id;
    const atual = porCadastro.get(k);
    if (!atual || (p.loja_id === lojaId && atual.loja_id !== lojaId)) {
      porCadastro.set(k, { ...p, outro_local: p.loja_id === lojaId ? null : p.lojas?.nome ?? "outro local" });
    }
  }
  const produtos = [...porCadastro.values()];
  const achar = indiceParecidos(produtos);
  const out: Conferencia[] = [];
  for (const item of itens) {
    if (acharDuplicado(produtos, item)) continue; // igual: o banco soma sozinho
    const opcoes = achar(item).slice(0, 3);
    if (opcoes.length) out.push({ item, opcoes });
  }
  return out;
}

const NOVO = "novo";

export function ConferirLancamentoDialog({ lista, onCancelar, onLancar }: {
  lista: Conferencia[];
  onCancelar: () => void;
  /** vinculos: item_id → produto_id (os que vão somar) */
  onLancar: (vinculos: Record<string, string>) => Promise<void>;
}) {
  // começa somando só nos de quase certeza (mesmo anúncio, modelo ou mesmas palavras); o resto vira produto novo
  const [escolha, setEscolha] = useState<Record<string, string>>(() =>
    Object.fromEntries(lista.map((c) => [c.item.id, c.opcoes[0].forte ? c.opcoes[0].item.id : NOVO])));
  const [rodando, setRodando] = useState(false);
  const somar = lista.filter((c) => escolha[c.item.id] !== NOVO).length;
  const todos = (f: (c: Conferencia) => string) => setEscolha(Object.fromEntries(lista.map((c) => [c.item.id, f(c)])));

  async function lancar() {
    setRodando(true);
    try {
      await onLancar(Object.fromEntries(Object.entries(escolha).filter(([, v]) => v !== NOVO)));
    } finally {
      setRodando(false);
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !rodando && onCancelar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Conferir antes de lançar</DialogTitle>
          <DialogDescription>
            {lista.length} item(ns) deste lote parecem com produto que já existe na loja. Escolha <b>Somar neste</b> (entra no estoque do cadastro
            que já existe) ou <b>Criar novo</b> (se for outra cor, tamanho, voltagem ou modelo). Os demais itens entram normalmente.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded bg-success/15 px-2 py-1 font-semibold text-success">{somar} vão somar</span>
          <span className="rounded bg-muted px-2 py-1 font-semibold">{lista.length - somar} vão criar cadastro novo</span>
          <span className="flex-1" />
          <Button size="sm" variant="outline" onClick={() => todos((c) => c.opcoes[0].item.id)}>Somar todos no mais parecido</Button>
          <Button size="sm" variant="outline" onClick={() => todos(() => NOVO)}>Criar todos novos</Button>
        </div>
        <ul className="space-y-2">
          {lista.map(({ item, opcoes }) => {
            const atual = escolha[item.id];
            return (
              <li key={item.id} className="rounded-md border p-2">
                <div className="flex gap-2">
                  {item.foto_url ? <img src={item.foto_url} alt="" className="size-10 shrink-0 rounded bg-white object-contain" /> : <div className="size-10 shrink-0 rounded bg-muted" />}
                  <div className="min-w-0 text-sm">
                    <div className="text-xs font-semibold text-muted-foreground">ITEM DO LOTE</div>
                    <div className="font-medium leading-snug">{item.titulo}</div>
                    <div className="text-xs text-muted-foreground">{item.quantidade} un. · {item.preco_venda != null ? fmtBRL(Number(item.preco_venda)) : "—"}</div>
                  </div>
                </div>
                <div className="mt-2 space-y-1">
                  {opcoes.map((o) => (
                    <label key={o.item.id} className={cn("flex cursor-pointer items-center gap-2 rounded border p-1.5 text-sm", atual === o.item.id ? "border-success bg-success/10" : "hover:bg-muted/50")}>
                      <input type="radio" name={item.id} className="size-4 accent-primary" checked={atual === o.item.id} onChange={() => setEscolha((e) => ({ ...e, [item.id]: o.item.id }))} />
                      {o.item.foto_url ? <img src={o.item.foto_url} alt="" className="size-8 shrink-0 rounded bg-white object-contain" /> : <div className="size-8 shrink-0 rounded bg-muted" />}
                      <span className="min-w-0 flex-1">
                        <b>{o.item.outro_local ? "Mesmo cadastro:" : "Somar neste:"}</b> {o.item.titulo}
                        <span className="block text-xs text-muted-foreground">
                          {o.item.outro_local && <span className="font-semibold text-primary">está em {o.item.outro_local} (cria a ficha aqui, com o mesmo nome e preço) · </span>}
                          {o.item.sku} · estoque {Number(o.item.estoque_atual)} · {fmtBRL(Number(o.item.preco_venda))} ·{" "}
                          <span className={o.forte ? "font-semibold text-success" : ""}>{TEXTO_PARECIDO[o.motivo]}</span>
                        </span>
                      </span>
                    </label>
                  ))}
                  <label className={cn("flex cursor-pointer items-center gap-2 rounded border p-1.5 text-sm", atual === NOVO ? "border-primary bg-primary/10" : "hover:bg-muted/50")}>
                    <input type="radio" name={item.id} className="size-4 accent-primary" checked={atual === NOVO} onChange={() => setEscolha((e) => ({ ...e, [item.id]: NOVO }))} />
                    <b>Criar novo</b> <span className="text-xs text-muted-foreground">é outro produto (outra cor, tamanho, voltagem ou modelo)</span>
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted-foreground">Ao somar, o cadastro que já existe continua com o nome e o preço dele; só a quantidade entra (custo vira a média). Cadastro de outro local: cria a ficha nesta loja ligada a ele (cadastro único).</p>
        <div className="sticky bottom-0 flex justify-end gap-2 bg-background pt-2">
          <Button variant="outline" onClick={onCancelar} disabled={rodando}>Cancelar</Button>
          <Button onClick={lancar} disabled={rodando}>{rodando ? <Loader2 className="animate-spin" /> : <PackageCheck />} Lançar no estoque</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

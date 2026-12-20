// Campos por categoria: o que o cadastro pede em cada categoria (ex.: Calçados → Tamanho/Número e Cor). Só o admin altera.
import { useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CATEGORIAS, useCamposCategoria, type CampoCategoria, type CategoriaCampos } from "@/lib/categorias";

export function CamposPorCategoria({ podeEditar }: { podeEditar: boolean }) {
  const { lista, carregar } = useCamposCategoria();
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState<CategoriaCampos | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [nova, setNova] = useState("");

  async function salvar() {
    if (!editando) return;
    const campos = editando.campos.map((c) => ({ ...c, nome: c.nome.trim(), opcoes: (c.opcoes ?? []).map((o) => o.trim()).filter(Boolean) })).filter((c) => c.nome);
    if (new Set(campos.map((c) => c.nome.toLowerCase())).size < campos.length) return toast.error("Tem dois campos com o mesmo nome.");
    setSalvando(true);
    const { error } = await supabase.from("categoria_campos").upsert({ categoria: editando.categoria, campos, ativo: editando.ativo, updated_at: new Date().toISOString() });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Campos de ${editando.categoria} salvos.`);
    setEditando(null);
    carregar();
  }
  const mudaCampo = (i: number, v: Partial<CampoCategoria>) => editando && setEditando({ ...editando, campos: editando.campos.map((c, j) => (j === i ? { ...c, ...v } : c)) });

  return (
    <Card className="p-3">
      <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setAberto(!aberto)}>
        {aberto ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        <span className="font-semibold">Campos por categoria</span>
        <span className="text-xs text-muted-foreground">· o que o cadastro avulso pede (número, cor, voltagem…). {lista.filter((x) => x.ativo).length} categoria(s) com campos.</span>
      </button>
      {aberto && (
        <div className="mt-3 space-y-2">
          {!podeEditar && <p className="text-xs text-muted-foreground">Só o administrador altera estes campos.</p>}
          <div className="divide-y rounded border">
            {lista.map((c) => (
              <div key={c.categoria} className="flex flex-wrap items-center gap-2 p-2 text-sm">
                <div className="min-w-0 flex-1">
                  <b>{c.categoria}</b>{!c.ativo && <span className="ml-1 text-xs text-muted-foreground">(desligada)</span>}
                  <div className="text-xs text-muted-foreground">{c.campos.map((x) => x.nome + (x.obrigatorio ? " *" : "")).join(" · ") || "sem campos"}</div>
                </div>
                {podeEditar && <Button size="sm" variant="outline" onClick={() => setEditando(JSON.parse(JSON.stringify(c)))}>Editar</Button>}
              </div>
            ))}
          </div>
          {podeEditar && (
            <div className="flex gap-2">
              <select value={nova} onChange={(e) => setNova(e.target.value)} className="h-9 flex-1 rounded-md border bg-background px-2 text-sm">
                <option value="">Adicionar campos a outra categoria…</option>
                {CATEGORIAS.filter((c) => !lista.some((x) => x.categoria === c)).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <Button size="sm" disabled={!nova} onClick={() => { setEditando({ categoria: nova, campos: [{ nome: "", obrigatorio: true, opcoes: [] }], ativo: true }); setNova(""); }}><Plus /> Adicionar</Button>
            </div>
          )}
          {editando && (
            <div className="space-y-2 rounded-md border border-primary p-2">
              <div className="flex items-center justify-between gap-2">
                <b>{editando.categoria}</b>
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={editando.ativo} onChange={(e) => setEditando({ ...editando, ativo: e.target.checked })} /> ligada</label>
              </div>
              {editando.campos.map((c, i) => (
                <div key={i} className="space-y-1 rounded border p-2">
                  <div className="flex items-center gap-2">
                    <Input value={c.nome} onChange={(e) => mudaCampo(i, { nome: e.target.value })} placeholder="Nome do campo (ex.: Cor)" className="h-8 flex-1" />
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!c.obrigatorio} onChange={(e) => mudaCampo(i, { obrigatorio: e.target.checked })} /> obrigatório</label>
                    <Button size="icon" variant="ghost" className="size-8 text-destructive" onClick={() => setEditando({ ...editando, campos: editando.campos.filter((_, j) => j !== i) })}><Trash2 /></Button>
                  </div>
                  <Input value={(c.opcoes ?? []).join(", ")} onChange={(e) => mudaCampo(i, { opcoes: e.target.value.split(",") })} placeholder="Sugestões separadas por vírgula (ex.: Preto, Branco, Azul)" className="h-8 text-xs" />
                </div>
              ))}
              <div className="flex flex-wrap justify-between gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditando({ ...editando, campos: [...editando.campos, { nome: "", obrigatorio: true, opcoes: [] }] })}><Plus /> Campo</Button>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditando(null)}>Cancelar</Button>
                  <Button size="sm" onClick={salvar} disabled={salvando}>{salvando && <Loader2 className="animate-spin" />} Salvar</Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

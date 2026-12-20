// Campos da categoria (número, cor, voltagem…) e lista de variações do cadastro avulso.
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BotaoCamera } from "@/components/leitor-camera";
import { cn } from "@/lib/utils";
import { nomeComVariacao, type Atributos, type CampoCategoria } from "@/lib/categorias";

export interface Variacao { atributos: Atributos; quantidade: string; codigo_barras: string }
export const variacaoVazia = (): Variacao => ({ atributos: {}, quantidade: "1", codigo_barras: "" });

const idLista = (c: CampoCategoria) => "opc-" + c.nome.replace(/\W/g, "");

/** Sugestões de cada campo (pode digitar outro valor). */
export function ListasDeOpcoes({ campos }: { campos: CampoCategoria[] }) {
  return <>{campos.filter((c) => c.opcoes?.length).map((c) => (
    <datalist key={c.nome} id={idLista(c)}>{c.opcoes!.map((o) => <option key={o} value={o} />)}</datalist>
  ))}</>;
}

export function CamposAtributos({ campos, valor, onChange, compacto = false }: {
  campos: CampoCategoria[]; valor: Atributos; onChange: (v: Atributos) => void; compacto?: boolean;
}) {
  return (
    <>
      {campos.map((c) => {
        const vazio = c.obrigatorio && !(valor[c.nome] ?? "").trim();
        return (
          <div key={c.nome} className={compacto ? "min-w-24 flex-1" : undefined}>
            <Label className="text-xs">{c.nome}{c.obrigatorio && <span className="text-destructive"> *</span>}</Label>
            <Input value={valor[c.nome] ?? ""} list={c.opcoes?.length ? idLista(c) : undefined} placeholder={c.opcoes?.slice(0, 3).join(", ")}
              onChange={(e) => onChange({ ...valor, [c.nome]: e.target.value })}
              className={cn("h-8", vazio && "border-destructive/60")} />
          </div>
        );
      })}
    </>
  );
}

export function ListaVariacoes({ nome, campos, variacoes, onChange }: {
  nome: string; campos: CampoCategoria[]; variacoes: Variacao[]; onChange: (v: Variacao[]) => void;
}) {
  const muda = (i: number, v: Partial<Variacao>) => onChange(variacoes.map((x, j) => (j === i ? { ...x, ...v } : x)));
  return (
    <div className="space-y-2 rounded-md border border-primary/40 bg-primary/5 p-2">
      <ListasDeOpcoes campos={campos} />
      <div className="text-sm font-semibold">Variações <span className="text-xs font-normal text-muted-foreground">· cada uma vira um produto com SKU, etiqueta e estoque próprios</span></div>
      {variacoes.map((v, i) => (
        <div key={i} className="space-y-1 rounded border bg-background p-2">
          <div className="flex flex-wrap items-end gap-2">
            <CamposAtributos campos={campos} valor={v.atributos} onChange={(a) => muda(i, { atributos: a })} compacto />
            <div className="w-16"><Label className="text-xs">Qtd</Label><Input value={v.quantidade} onChange={(e) => muda(i, { quantidade: e.target.value })} inputMode="decimal" className="h-8 text-right" /></div>
            {variacoes.length > 1 && <Button type="button" size="icon" variant="ghost" className="size-8 text-destructive" title="Tirar esta variação" onClick={() => onChange(variacoes.filter((_, j) => j !== i))}><Trash2 /></Button>}
          </div>
          <div className="flex gap-1">
            <Input value={v.codigo_barras} onChange={(e) => muda(i, { codigo_barras: e.target.value.replace(/\D/g, "") })} inputMode="numeric" placeholder="Código de barras desta variação (opcional)" className="h-8 text-xs" />
            <BotaoCamera rotulo="" onLido={(c) => muda(i, { codigo_barras: c.replace(/\D/g, "") })} />
          </div>
          {nome.trim() && <div className="text-xs text-muted-foreground">Nome: <b className="text-foreground">{nomeComVariacao(nome, campos, v.atributos)}</b></div>}
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...variacoes, { ...variacaoVazia(), atributos: { ...variacoes[variacoes.length - 1]?.atributos } }])}>
        <Plus /> Adicionar variação
      </Button>
    </div>
  );
}

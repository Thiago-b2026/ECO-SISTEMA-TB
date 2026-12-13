// Um campo só para o custo, com o seletor "R$ | %": digita o valor real ou a % do preço (a margem negociada).
// A escolha fica guardada no aparelho e vira o padrão da próxima vez.
import { useEffect, useState } from "react";
import { lerNumero } from "@/lib/precificacao";
import { fmtBRL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Modo = "valor" | "pct";
const CHAVE = "custo.modo";
const txt = (n: number) => String(n).replace(".", ",");

/** `custo` é sempre o valor em R$ (texto); `preco` é o preço de referência usado no %. */
export function CampoCusto({ custo, onCusto, preco, label = "Custo" }: { custo: string; onCusto: (v: string) => void; preco: string; label?: string }) {
  const [modo, setModo] = useState<Modo>(() => (localStorage.getItem(CHAVE) === "pct" ? "pct" : "valor"));
  const p = lerNumero(preco);
  const c = lerNumero(custo);
  const pctAtual = c != null && p ? Math.round((c / p) * 1000) / 10 : null;
  const [pct, setPct] = useState(pctAtual != null ? txt(pctAtual) : "");

  // no modo %, mudar o preço recalcula o custo
  useEffect(() => {
    if (modo !== "pct") return;
    const n = lerNumero(pct);
    if (n != null && p) onCusto(txt(Math.round(p * n) / 100));
  }, [preco]);

  function trocar(m: Modo) {
    setModo(m);
    localStorage.setItem(CHAVE, m);
    if (m === "pct") setPct(pctAtual != null ? txt(pctAtual) : "");
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <Label>{label}</Label>
        <div className="inline-flex rounded-md border p-0.5 text-xs" role="radiogroup" aria-label="Custo em valor ou porcentagem">
          {([["valor", "R$"], ["pct", "%"]] as const).map(([m, nome]) => (
            <button key={m} type="button" role="radio" aria-checked={modo === m} onClick={() => trocar(m)}
              className={cn("rounded px-2 py-0.5 font-semibold", modo === m ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
              title={m === "valor" ? "Digitar o valor do custo" : "Digitar o custo em % do preço"}>{nome}</button>
          ))}
        </div>
      </div>
      {modo === "valor" ? (
        <Input value={custo} onChange={(e) => onCusto(e.target.value)} inputMode="decimal" placeholder="valor em R$" />
      ) : (
        <Input value={pct} inputMode="decimal" placeholder="% do preço (ex.: 45)"
          onChange={(e) => {
            setPct(e.target.value);
            const n = lerNumero(e.target.value);
            onCusto(n != null && p ? txt(Math.round(p * n) / 100) : "");
          }} />
      )}
      <div className="mt-0.5 h-4 text-xs text-muted-foreground">
        {modo === "valor" ? (pctAtual != null ? `= ${txt(pctAtual)}% do preço` : "") : c != null ? `= ${fmtBRL(c)}` : p ? "" : "informe o preço primeiro"}
      </div>
    </div>
  );
}

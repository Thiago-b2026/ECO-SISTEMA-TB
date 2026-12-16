// Busca no Mercado Livre para o Produto avulso — mesmo jeito do "Inserir produto" do lote:
// Link (pela extensão, o anúncio exato), Nome ou Código de barras (pela API do ML).
import { useState } from "react";
import { ExternalLink, Loader2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { buscarMLComAviso, type Candidato, type TipoBusca } from "@/lib/lotes";
import { candidatoDaCaptura, capturarPeloNavegador, extensaoInstalada, extensaoLeCatalogo, versaoExtensao } from "@/lib/captura-ml";
import { fmtBRL } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const ABAS: { id: TipoBusca; label: string; placeholder: string }[] = [
  { id: "link", label: "Link do anúncio", placeholder: "Cole o link do Mercado Livre" },
  { id: "nome", label: "Nome", placeholder: "Digite o nome do produto" },
  { id: "ean", label: "Código de barras", placeholder: "Bipe ou digite o código" },
];

export function BuscaMLAvulso({ escolhido, onEscolher }: { escolhido: Candidato | null; onEscolher: (c: Candidato | null) => void }) {
  const [aba, setAba] = useState<TipoBusca>("link");
  const [busca, setBusca] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [candidatos, setCandidatos] = useState<Candidato[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    const texto = busca.trim();
    if (!texto) return;
    setBuscando(true);
    setCandidatos(null);
    setAviso(null);
    // link + extensão: lê o anúncio exato pelo navegador (a aba precisa abrir ainda dentro do clique)
    if (aba === "link" && extensaoInstalada()) {
      try {
        const c = await capturarPeloNavegador(texto);
        onEscolher(candidatoDaCaptura(c));
        toast.success("Anúncio lido no Mercado Livre.");
        setBuscando(false);
        return;
      } catch (err) {
        setAviso(`A extensão não conseguiu ler o anúncio: ${(err as Error).message}`);
      }
    }
    try {
      const { candidatos: r, aviso: a } = await buscarMLComAviso(aba, texto, 5);
      setCandidatos(r);
      if (a) setAviso((x) => (x ? `${x} · ${a}` : a));
      if (r.length === 0) setAviso((x) => [x, "Nada encontrado no Mercado Livre. Tente pela aba Nome ou preencha à mão."].filter(Boolean).join(" · "));
    } catch (err) {
      // fica na tela (o aviso do canto some rápido e ninguém consegue ler o motivo)
      setAviso((x) => [x, (err as Error).message].filter(Boolean).join(" · "));
    } finally {
      setBuscando(false);
    }
  }

  if (escolhido) {
    return (
      <div className="flex gap-3 rounded-md border border-success/50 bg-success/10 p-2">
        {escolhido.foto ? <img src={escolhido.foto} alt="" className="size-16 shrink-0 rounded bg-white object-contain" /> : <div className="size-16 shrink-0 rounded bg-muted" />}
        <div className="min-w-0 flex-1 text-xs">
          <div className="text-sm font-medium leading-snug">{escolhido.titulo}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span>Mercado Livre: <b className="text-sm">{escolhido.preco != null ? fmtBRL(escolhido.preco) : "sem preço"}</b></span>
            {escolhido.preco_original != null && escolhido.preco_original > (escolhido.preco ?? 0) && <span className="text-muted-foreground line-through">{fmtBRL(escolhido.preco_original)}</span>}
            {escolhido.marca && <span className="text-muted-foreground">{escolhido.marca}</span>}
            {escolhido.link && <a href={escolhido.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">ver anúncio <ExternalLink className="size-3" /></a>}
          </div>
        </div>
        <Button type="button" size="icon" variant="ghost" title="Buscar outro" onClick={() => { onEscolher(null); setCandidatos(null); }}><X /></Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex flex-wrap gap-1">
        {ABAS.map((a) => (
          <Button key={a.id} type="button" size="sm" variant={aba === a.id ? "default" : "outline"} className="h-7" onClick={() => { setAba(a.id); setCandidatos(null); setAviso(null); }}>{a.label}</Button>
        ))}
      </div>
      <form onSubmit={buscar} className="flex flex-wrap gap-2">
        <Input className="min-w-[12rem] flex-1" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={ABAS.find((a) => a.id === aba)!.placeholder} inputMode={aba === "ean" ? "numeric" : undefined} />
        <Button type="submit" disabled={buscando || !busca.trim()}>{buscando ? <Loader2 className="animate-spin" /> : <Search />} Buscar no ML</Button>
      </form>
      {aba === "link" && (
        extensaoLeCatalogo()
          ? <p className="text-[11px] text-muted-foreground">🧩 Extensão {versaoExtensao()} instalada (lê anúncio e catálogo).</p>
          : <div className="space-y-1 rounded-md border border-warning bg-warning/15 p-2 text-xs">
              <p className="font-semibold">🧩 {extensaoInstalada() ? `A extensão deste computador está antiga (${versaoExtensao()}).` : "A extensão não está ativa neste computador."}</p>
              <p>Assim, a busca por link pode vir sem preço ou não achar o anúncio (links meli.la não abrem).</p>
              <p>Confira em <code>chrome://extensions</code> se a "Salvados LP" está ligada e aperte F5 aqui. Se não estiver lá, <a href="/extensao-salvados-lp.zip" download className="font-semibold text-primary underline">baixe a extensão</a>. Enquanto isso, use a busca por <b>Nome</b>.</p>
            </div>
      )}
      {aviso && <p className="rounded-md border border-warning bg-warning/15 p-2 text-xs">⚠️ {aviso}</p>}
      {candidatos && candidatos.length > 0 && (
        <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
          {candidatos.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onEscolher(c)} className="flex w-full gap-3 p-2 text-left hover:bg-muted">
                {c.foto ? <img src={c.foto} alt="" className="size-12 shrink-0 rounded bg-white object-contain" /> : <div className="size-12 shrink-0 rounded bg-muted" />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm leading-snug">{c.titulo}</div>
                  <div className="text-xs"><b>{c.preco != null ? fmtBRL(c.preco) : "sem preço"}</b>{c.marca ? ` · ${c.marca}` : ""}</div>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

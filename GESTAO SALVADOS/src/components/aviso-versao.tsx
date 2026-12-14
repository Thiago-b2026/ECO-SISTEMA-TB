// Avisa quando sai uma versão nova do sistema (publicação na Vercel) com a tela já aberta.
// Não recarrega sozinho (pode ter uma venda no meio): mostra a faixa e a pessoa clica em "Atualizar agora".
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

/** script principal que esta aba carregou (ex.: /assets/index-AbC123.js) */
function scriptAtual(): string | null {
  const s = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((x) => new URL(x.src).pathname);
  return s.find((p) => /\/assets\/index-[^/]+\.js$/.test(p)) ?? null;
}

/** script principal publicado agora no servidor */
export function scriptDoHtml(html: string): string | null {
  return html.match(/\/assets\/index-[^"'\s]+\.js/)?.[0] ?? null;
}

export function AvisoVersao() {
  const [nova, setNova] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const atual = scriptAtual();
    if (!atual) return;
    let ultima = 0;
    const conferir = async () => {
      if (Date.now() - ultima < 60_000) return;
      ultima = Date.now();
      try {
        const r = await fetch(`/index.html?v=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const publicado = scriptDoHtml(await r.text());
        if (publicado && publicado !== atual) setNova(true);
      } catch { /* sem internet: tenta de novo depois */ }
    };
    const id = window.setInterval(conferir, 3 * 60_000);
    const aoVoltar = () => { if (document.visibilityState === "visible") void conferir(); };
    window.addEventListener("focus", aoVoltar);
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", aoVoltar);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, []);
  if (!nova) return null;
  return (
    <div className="fixed inset-x-0 top-0 z-[60] flex flex-wrap items-center justify-center gap-3 bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-lg">
      <span>🔄 Saiu uma versão nova do sistema.</span>
      <button onClick={() => window.location.reload()} className="flex items-center gap-1 rounded-md bg-background px-3 py-1 text-foreground hover:opacity-90">
        <RefreshCw className="size-4" /> Atualizar agora
      </button>
      <span className="text-xs font-normal opacity-80">(termine a venda em andamento antes)</span>
    </div>
  );
}

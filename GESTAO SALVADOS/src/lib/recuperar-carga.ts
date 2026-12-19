// Tela que não abre logo depois de uma publicação ("Failed to fetch dynamically imported module").
// Quem abre o sistema no meio da troca de versão recebe 404 de um arquivo, e o navegador GUARDA esse 404 por muito tempo
// (os arquivos de /assets são "immutable"): nem F5 resolve. Aqui o sistema busca de novo só os arquivos com erro e recarrega.

const CHAVE = "salvados:recuperou-carga";
const ESPERA_MS = 60_000;

export function ehErroDeCarga(erro: unknown): boolean {
  const msg = erro instanceof Error ? erro.message : String(erro ?? "");
  return /dynamically imported module|importing a module script failed|unable to preload css|error loading dynamically/i.test(msg);
}

/** Recarrega sozinho no máximo 1 vez por minuto, para nunca ficar recarregando sem parar. */
export function podeRecarregarSozinho(ultima: string | null, agora: number): boolean {
  const n = Number(ultima);
  return !ultima || !Number.isFinite(n) || agora - n > ESPERA_MS;
}

/** Renova no navegador os arquivos do sistema que esta página usou (troca o 404 guardado pelo arquivo certo). */
async function renovarArquivos(erro: unknown) {
  const urls = new Set<string>();
  const doErro = (erro instanceof Error ? erro.message : "").match(/(https?:\/\/[^\s"']+)?\/assets\/[^\s"']+/)?.[0];
  if (doErro) urls.add(new URL(doErro, location.origin).href);
  for (const r of performance.getEntriesByType("resource") as (PerformanceResourceTiming & { responseStatus?: number })[]) {
    if (r.name.startsWith(`${location.origin}/assets/`) && r.responseStatus !== 200) urls.add(r.name);
  }
  await Promise.allSettled([...urls].map((u) => fetch(u, { cache: "reload" })));
}

export async function recuperarERecarregar(erro: unknown) {
  // não espera para sempre se a internet estiver ruim
  await Promise.race([renovarArquivos(erro), new Promise((ok) => setTimeout(ok, 8000))]);
  location.reload();
}

/** Devolve true se vai recarregar sozinho. */
export function tentarRecuperar(erro: unknown): boolean {
  if (!ehErroDeCarga(erro)) return false;
  try {
    if (!podeRecarregarSozinho(sessionStorage.getItem(CHAVE), Date.now())) return false;
    sessionStorage.setItem(CHAVE, String(Date.now()));
  } catch {
    return false; // sem como lembrar que já tentou: deixa o botão
  }
  void recuperarERecarregar(erro);
  return true;
}

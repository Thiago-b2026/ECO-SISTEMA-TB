// Página de um quadro que abre DENTRO do Portal (POP, Precificação): lista os arquivos da pasta
// <codigo>/ do bucket PRIVADO "portal-arquivos". Quem lê é decidido pelo banco (só quem tem acesso
// ao sistema; a política olha só a 1ª parte do caminho, então subpastas valem igual); só o admin
// envia, troca ou apaga.
// - SUBPASTAS = um treinamento cada (ex.: pop/Deposito Salvados LP/). Na raiz do quadro aparecem
//   como cartões; dentro de cada uma ficam o POP, o workbook, o PDF e o vídeo daquele treinamento.
// - HTML e Markdown abrem aqui mesmo, numa moldura isolada (sandbox, sem acesso ao login do Portal).
// - PDF abre aqui ou em nova aba. Vídeo (mp4/webm) toca aqui. Planilhas, CSV e o resto: baixar.
// - Quadro SEM subpastas (Precificação): ao entrar, abre DIRETO o conteúdo principal, o primeiro
//   HTML em ordem de nome. Quadro COM subpastas (POP): cartões, e no cartão a lista para escolher.
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { marked } from "marked";
import { BUCKET, supabase } from "../lib/supabase";
import { QUADROS } from "../lib/quadros";
import { enderecoDoQuadro, irPara, useBusca, voltarUmNivel } from "../lib/navegacao";

interface Arquivo {
  nome: string;
  tamanho: number;
  atualizado: string | null;
}

interface Visualizacao {
  titulo: string;
  html?: string; // para srcdoc
  url?: string; // blob (PDF)
  video?: string; // URL assinada (vídeo)
}

const extensao = (nome: string) => (nome.split(".").pop() ?? "").toLowerCase();
const tituloDoArquivo = (nome: string) => nome.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
const VIDEO = new Set(["mp4", "webm"]);
const ABRE_AQUI = new Set(["html", "htm", "md", "txt", "pdf", ...VIDEO]);
const MAX_MB = 50;

function tamanhoLegivel(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Nome seguro para o armazenamento (sem acento e sem caracteres especiais). */
export function nomeSeguro(nome: string) {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._() -]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const paginaSimples = (corpo: string) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{font-family:ui-sans-serif,system-ui,"Segoe UI",Roboto,Arial,sans-serif;line-height:1.55;color:#1f2933;max-width:960px;margin:0 auto;padding:16px}
h1,h2,h3{line-height:1.25}table{border-collapse:collapse;width:100%;display:block;overflow-x:auto;font-size:14px}
th,td{border:1px solid #d9dee5;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f2f5f8}
pre{white-space:pre-wrap;word-break:break-word}code{background:#f2f5f8;padding:1px 4px;border-radius:4px}
</style></head><body>${corpo}</body></html>`;

export default function Arquivos({ codigo, admin }: { codigo: string; admin: boolean }) {
  const info = QUADROS[codigo];
  // treinamento (subpasta) e arquivo abertos ficam no endereço (?t=&a=), para o "voltar" subir um nível
  const { pasta, arquivo: aberto } = useBusca();
  const [pastas, setPastas] = useState<string[]>([]);
  const [arquivos, setArquivos] = useState<Arquivo[] | null>(null);
  // de qual pasta é a lista carregada (evita usar a lista da pasta anterior ao trocar)
  const [carregadoDe, setCarregadoDe] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [ver, setVer] = useState<Visualizacao | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  // quadro sem subpastas: abre o principal só na entrada (depois de voltar, a pessoa fica na lista)
  const abriuPrincipal = useRef(false);

  const base = pasta ? `${codigo}/${pasta}` : codigo;
  const caminho = (nome: string) => `${base}/${nome}`;

  const carregar = useCallback(async () => {
    setErro(null);
    const { data, error } = await supabase.storage.from(BUCKET).list(base, { limit: 1000, sortBy: { column: "name", order: "asc" } });
    if (error) {
      setErro("Não foi possível carregar os arquivos. Tente de novo.");
      setCarregadoDe(base);
      setPastas([]);
      setArquivos([]);
      return;
    }
    const itens = (data ?? []).filter((f) => !f.name.startsWith("."));
    setCarregadoDe(base);
    // no Supabase Storage, subpasta vem sem id
    setPastas(itens.filter((f) => !f.id).map((f) => f.name));
    setArquivos(
      itens
        .filter((f) => f.id)
        .map((f) => ({ nome: f.name, tamanho: (f.metadata as { size?: number } | null)?.size ?? 0, atualizado: f.updated_at ?? null })),
    );
  }, [base]);

  useEffect(() => {
    setArquivos(null);
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (abriuPrincipal.current || aberto || !arquivos?.length || carregadoDe !== base) return;
    // quadro com treinamentos (subpastas): nada abre sozinho. Na raiz aparecem os cartões e, dentro
    // de um cartão, a lista dos arquivos dele (vídeo, POP, PDF...) para a pessoa escolher.
    if (pasta || pastas.length) return;
    const principal = arquivos.find((a) => ["html", "htm"].includes(extensao(a.nome)));
    abriuPrincipal.current = true;
    // "substituir": o voltar não cai de novo na lista vazia antes do relatório
    if (principal) irPara(enderecoDoQuadro(codigo, "", principal.nome), { substituir: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arquivos, pastas, carregadoDe]);

  // arquivo no endereço → mostra; sem arquivo → volta para a lista
  useEffect(() => {
    if (!aberto) {
      setVer(null);
      return;
    }
    if (!arquivos || carregadoDe !== base) return;
    const a = arquivos.find((x) => x.nome === aberto);
    if (a) void mostrar(a);
    else irPara(enderecoDoQuadro(codigo, pasta), { substituir: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto, arquivos, carregadoDe]);

  // libera a memória do PDF ao fechar
  useEffect(() => () => { if (ver?.url) URL.revokeObjectURL(ver.url); }, [ver]);

  function entrarNaPasta(nome: string) {
    setAviso(null);
    irPara(enderecoDoQuadro(codigo, nome));
  }

  function novoTreinamento() {
    const nome = nomeSeguro(window.prompt("Nome do treinamento (vira uma pasta). Ex.: Deposito Salvados LP") ?? "");
    if (!nome) return;
    entrarNaPasta(nome);
    setAviso(`Pasta "${nome}" pronta: envie os arquivos. Ela aparece para a equipe depois do primeiro arquivo.`);
  }

  async function baixarBlob(nome: string) {
    const { data, error } = await supabase.storage.from(BUCKET).download(caminho(nome));
    if (error || !data) throw new Error("Não foi possível abrir o arquivo.");
    return data;
  }

  /** Abre um arquivo: os que abrem aqui viram um passo no endereço; o resto é baixado. */
  function abrir(a: Arquivo) {
    if (ABRE_AQUI.has(extensao(a.nome))) irPara(enderecoDoQuadro(codigo, pasta, a.nome));
    else void baixar(a);
  }

  async function mostrar(a: Arquivo) {
    setAviso(null);
    setOcupado(a.nome);
    try {
      const ext = extensao(a.nome);
      const titulo = tituloDoArquivo(a.nome);
      if (ext === "pdf") {
        const blob = await baixarBlob(a.nome);
        setVer({ titulo, url: URL.createObjectURL(new Blob([blob], { type: "application/pdf" })) });
      } else if (VIDEO.has(ext)) {
        // vídeo toca direto do armazenamento (URL assinada de 3 h), sem baixar tudo antes
        const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho(a.nome), 3 * 60 * 60);
        if (error || !data) throw new Error("Não foi possível abrir o vídeo.");
        setVer({ titulo, video: data.signedUrl });
      } else if (ext === "html" || ext === "htm") {
        setVer({ titulo, html: await (await baixarBlob(a.nome)).text() });
      } else if (ext === "md") {
        const texto = await (await baixarBlob(a.nome)).text();
        setVer({ titulo, html: paginaSimples(await marked.parse(texto)) });
      } else if (ext === "txt") {
        const texto = await (await baixarBlob(a.nome)).text();
        setVer({ titulo, html: paginaSimples(`<pre>${escapar(texto)}</pre>`) });
      } else {
        await baixar(a);
      }
    } catch (e) {
      setAviso((e as Error).message);
    } finally {
      setOcupado(null);
    }
  }

  async function baixar(a: Arquivo) {
    setAviso(null);
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(caminho(a.nome), 60, { download: a.nome });
    if (error || !data) {
      setAviso("Não foi possível baixar o arquivo.");
      return;
    }
    window.location.assign(data.signedUrl);
  }

  async function enviar(e: ChangeEvent<HTMLInputElement>) {
    const lista = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (lista.length === 0) return;
    setAviso(null);
    const grandes = lista.filter((f) => f.size > MAX_MB * 1024 * 1024);
    const falhas: string[] = grandes.map((f) => `${f.name} (passa de ${MAX_MB} MB)`);
    const enviar = lista.filter((f) => f.size <= MAX_MB * 1024 * 1024);
    for (const [i, f] of enviar.entries()) {
      setOcupado(`Enviando ${i + 1} de ${enviar.length}: ${f.name}`);
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(caminho(nomeSeguro(f.name)), f, { upsert: true, contentType: f.type || undefined });
      if (error) falhas.push(`${f.name} (${error.message})`);
    }
    setOcupado(null);
    setAviso(falhas.length ? `Não foram enviados: ${falhas.join("; ")}` : `${enviar.length} arquivo(s) enviado(s).`);
    carregar();
  }

  async function apagar(a: Arquivo) {
    if (!window.confirm(`Apagar "${a.nome}"? Não dá para desfazer.`)) return;
    setOcupado(a.nome);
    const { error } = await supabase.storage.from(BUCKET).remove([caminho(a.nome)]);
    setOcupado(null);
    setAviso(error ? "Não foi possível apagar o arquivo." : `"${a.nome}" apagado.`);
    carregar();
  }

  if (ver) {
    return (
      <div className="fixed inset-0 z-20 flex flex-col bg-background">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-3">
          <div className="titulo min-w-0 truncate text-sm sm:text-base">{ver.titulo}</div>
          <div className="flex shrink-0 gap-2">
            {(ver.url || ver.video) && (
              <a className="botao-secundario px-3 py-2" href={ver.url ?? ver.video} target="_blank" rel="noopener noreferrer">Nova aba</a>
            )}
            {(arquivos?.length ?? 0) > 1 || pasta || admin ? (
              <button className="botao-secundario px-3 py-2" onClick={voltarUmNivel}>Outros arquivos</button>
            ) : null}
            <button className="botao-primario px-3 py-2" onClick={() => irPara("/")}>Portal</button>
          </div>
        </div>
        {ver.video ? (
          <div className="flex flex-1 items-center justify-center bg-black">
            <video src={ver.video} controls autoPlay playsInline className="max-h-full w-full" />
          </div>
        ) : ver.url ? (
          <iframe title={ver.titulo} src={ver.url} className="w-full flex-1 border-0 bg-white" />
        ) : (
          // moldura isolada: os scripts da página rodam, mas sem acesso ao login do Portal
          <iframe title={ver.titulo} srcDoc={ver.html} sandbox="allow-scripts allow-popups allow-modals allow-downloads" className="w-full flex-1 border-0 bg-white" />
        )}
      </div>
    );
  }

  const naRaiz = !pasta;

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
      <div className="mb-5 flex items-start gap-4">
        <div className="grid size-14 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">{info.icone}</div>
        <div className="min-w-0 flex-1">
          <h2 className="titulo text-xl leading-tight">{naRaiz ? info.titulo : tituloDoArquivo(pasta)}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{naRaiz ? info.descricao : info.titulo}</p>
        </div>
        {!naRaiz && (
          <button className="botao-secundario shrink-0 px-3 py-2" onClick={() => entrarNaPasta("")}>← Todos</button>
        )}
      </div>

      {admin && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border bg-card p-4">
          <button className="botao-primario" onClick={() => entrada.current?.click()} disabled={!!ocupado}>
            + Enviar arquivos{naRaiz ? "" : " nesta pasta"}
          </button>
          {naRaiz && (
            <button className="botao-secundario" onClick={novoTreinamento} disabled={!!ocupado}>+ Nova pasta</button>
          )}
          <span className="text-xs text-muted-foreground">
            Só o administrador vê esta parte. Arquivo com o mesmo nome é substituído. Até {MAX_MB} MB por arquivo.
          </span>
          <input ref={entrada} type="file" multiple className="hidden" onChange={enviar} />
        </div>
      )}

      {ocupado && <p className="mb-3 text-sm text-muted-foreground">{ocupado.startsWith("Enviando") ? ocupado : "Abrindo…"}</p>}
      {aviso && <p className="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">{aviso}</p>}

      {naRaiz && pastas.length > 0 && (
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pastas.map((p) => (
            <button
              key={p}
              onClick={() => entrarNaPasta(p)}
              className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition hover:border-primary hover:shadow-sm"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">{info.icone}</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{tituloDoArquivo(p)}</span>
                <span className="block text-xs text-muted-foreground">Abrir treinamento</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {arquivos === null ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : erro ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center">
          <p className="text-sm">{erro}</p>
          <button className="botao-primario mt-4" onClick={carregar}>Tentar de novo</button>
        </div>
      ) : arquivos.length === 0 ? (
        naRaiz && pastas.length > 0 ? null : (
          <div className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
            Ainda não há arquivos aqui.{admin && " Use “+ Enviar arquivos” para colocar os primeiros."}
          </div>
        )
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {arquivos.map((a) => {
            const ext = extensao(a.nome);
            return (
              <li key={a.nome} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="grid h-8 w-12 shrink-0 place-items-center rounded bg-primary/10 text-[11px] font-bold uppercase text-primary">{ext || "?"}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium" title={a.nome}>{tituloDoArquivo(a.nome)}</div>
                  <div className="text-xs text-muted-foreground">
                    {tamanhoLegivel(a.tamanho)}
                    {a.atualizado && ` · atualizado em ${new Date(a.atualizado).toLocaleDateString("pt-BR")}`}
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  {ABRE_AQUI.has(ext) && (
                    <button className="botao-primario px-3 py-2" onClick={() => abrir(a)} disabled={!!ocupado}>
                      {VIDEO.has(ext) ? "Assistir" : "Abrir"}
                    </button>
                  )}
                  <button className="botao-secundario px-3 py-2" onClick={() => baixar(a)} disabled={!!ocupado}>Baixar</button>
                  {admin && (
                    <button className="botao-secundario px-3 py-2 text-destructive" onClick={() => apagar(a)} disabled={!!ocupado} aria-label={`Apagar ${a.nome}`}>Apagar</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

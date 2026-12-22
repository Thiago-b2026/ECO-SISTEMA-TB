// Quadro MARKETING: um cartão para cada ferramenta de divulgação.
// 1º cartão: LOCUTOR DE SUPERMERCADO (/marketing/locutor) – cola o texto, a IA arruma como locução
// (opcional), escolhe a voz e gera o MP3. Vozes (/marketing/vozes): modelar uma voz a partir de um
// áudio (pessoa que AUTORIZOU) ou cadastrar uma voz pronta da ElevenLabs.
// Quem vê cada parte: public.minhas_telas('marketing') → marketing.locutor e marketing.vozes.
// Tudo o que usa chave (voz e IA) passa pela função "marketing-locutor" (Supabase), nunca pelo navegador.
// >>> CARTÃO NOVO: incluir em CARTOES; quando tiver tela, dar uma "secao" e tratá-la no componente.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "../lib/supabase";
import { irPara } from "../lib/navegacao";
import { IconeMegafone, IconeMicrofone, QUADROS } from "../lib/quadros";
import { mixar, type VolumeTrilha } from "../lib/mixagem";

const FUNCAO = "marketing-locutor";
const BUCKET = "marketing-audios";
const MAX = 5000;
const mk = () => supabase.schema("marketing");

interface Cartao {
  secao?: string;
  tela?: string;
  titulo: string;
  descricao: string;
  icone: ReactNode;
  /** false = tem endereço, mas não aparece como cartão (abre por um botão de outra tela) */
  naGrade?: boolean;
}

const CARTOES: Cartao[] = [
  { secao: "locutor", tela: "marketing.locutor", titulo: "Locutor de Supermercado", descricao: "Cole o texto da oferta ou do aviso e gere a locução com voz", icone: <IconeMegafone /> },
  { secao: "vozes", tela: "marketing.vozes", titulo: "Vozes e trilhas", descricao: "Vozes do locutor e músicas de fundo", icone: <IconeMicrofone />, naGrade: false },
];

/** Chama a função do servidor e devolve a mensagem de erro dela, em português. */
async function chamar<T>(body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke(FUNCAO, { body: body as Record<string, unknown> });
  if (error) {
    let msg = "Não foi possível falar com o servidor. Tente de novo.";
    const resposta = (error as { context?: Response }).context;
    if (resposta && typeof resposta.json === "function") {
      try {
        const j = await resposta.json();
        if (j?.erro) msg = j.erro;
      } catch { /* sem corpo */ }
    }
    throw new Error(msg);
  }
  return data as T;
}

export default function Marketing({ codigo, secao }: { codigo: string; secao: string }) {
  const [telas, setTelas] = useState<Set<string> | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    supabase.rpc("minhas_telas", { _app: "marketing" }).then(({ data, error }) => {
      // se a consulta falhar, não bloqueia todo mundo: mostra os cartões com um aviso
      if (error) {
        setAviso("Não foi possível conferir as suas permissões agora. Algumas ações podem ser recusadas.");
        setTelas(new Set(CARTOES.map((c) => c.tela ?? "")));
      } else setTelas(new Set((data ?? []) as string[]));
    });
  }, []);

  const visiveis = CARTOES.filter((c) => !c.tela || telas?.has(c.tela));
  const atual = visiveis.find((c) => c.secao && c.secao === secao);

  useEffect(() => {
    if (telas && secao && !atual) irPara(`/${codigo}`, { substituir: true });
  }, [telas, secao, atual, codigo]);

  if (telas === null) return <p className="mx-auto max-w-5xl px-4 py-10 text-sm text-muted-foreground">Carregando…</p>;
  if (atual?.secao === "locutor") return <Locutor podeVozes={telas.has("marketing.vozes")} />;
  if (atual?.secao === "vozes") return <Vozes />;

  const info = QUADROS[codigo];
  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
      <h2 className="titulo text-xl">{info.titulo}</h2>
      <p className="mb-5 mt-1 text-sm text-muted-foreground">{info.descricao}</p>
      {aviso && <Aviso tipo="alerta">{aviso}</Aviso>}
      <div className="grid gap-4 sm:grid-cols-2">
        {visiveis.filter((c) => c.naGrade !== false).map((c) => {
          const miolo = (
            <>
              <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">{c.icone}</span>
              <span className="min-w-0">
                <span className="titulo block leading-tight">{c.titulo}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{c.descricao}</span>
                <span className="titulo mt-3 block text-xs text-primary">{c.secao ? "Abrir →" : "Em breve"}</span>
              </span>
            </>
          );
          const classe = "flex items-start gap-4 rounded-xl border border-border bg-card p-5 text-left shadow-sm";
          return c.secao ? (
            <button key={c.titulo} className={`${classe} transition hover:border-primary hover:shadow-md`} onClick={() => irPara(`/${codigo}/${c.secao}`)}>{miolo}</button>
          ) : (
            <div key={c.titulo} className={`${classe} border-dashed opacity-70`} aria-disabled>{miolo}</div>
          );
        })}
      </div>
    </main>
  );
}

// ================================================================= LOCUTOR

type Provedor = "google" | "azure" | "elevenlabs";
const GRATIS: Provedor[] = ["google", "azure"];
const NOME_PROVEDOR: Record<Provedor, string> = { google: "Google", azure: "Azure", elevenlabs: "ElevenLabs" };

interface Voz { id: string; nome: string; origem: "pronta" | "modelada"; provedor: Provedor; descricao: string | null; voice_id: string }
interface Unidade { id: string; nome: string }
interface Trilha { id: string; nome: string; audio_path: string; origem: string | null }
interface Locucao {
  id: string; titulo: string; tipo: string; onde: string; ritmo: string; roteiro: string; texto_colado: string | null;
  audio_path: string; criado_em: string; voz_id: string | null; vozes: { nome: string } | null;
  trilha_id?: string | null; trilha_volume?: VolumeTrilha | null;
}
const VOLUMES = [
  { v: "baixo", t: "Baixo" },
  { v: "medio", t: "Médio" },
  { v: "alto", t: "Alto" },
];

const TIPOS = [
  { v: "promocao", t: "Promoção", d: "Ofertas e preços" },
  { v: "comunicado", t: "Comunicado", d: "Avisos e informações" },
  { v: "aviso", t: "Aviso rápido", d: "Pão quente, loja fechando, chamada…" },
];
const ONDES = [
  { v: "loja", t: "Dentro da loja", d: "Só o conteúdo" },
  { v: "externa", t: "Carro de som", d: "Chama para a loja e repete o nome" },
];
const RITMOS = [
  { v: "calmo", t: "Calmo" },
  { v: "normal", t: "Normal" },
  { v: "acelerado", t: "Acelerado" },
];

function Locutor({ podeVozes }: { podeVozes: boolean }) {
  const [vozes, setVozes] = useState<Voz[]>([]);
  const [unidades, setUnidades] = useState<Unidade[]>([]);
  const [historico, setHistorico] = useState<Locucao[]>([]);
  const [erroBanco, setErroBanco] = useState<string | null>(null);

  const [tipo, setTipo] = useState("promocao");
  const [onde, setOnde] = useState("loja");
  const [ritmo, setRitmo] = useState("normal");
  const [vozId, setVozId] = useState("");
  const [unidadeId, setUnidadeId] = useState("");
  const [titulo, setTitulo] = useState("");
  const [colado, setColado] = useState("");
  const [roteiro, setRoteiro] = useState("");
  const [trilhas, setTrilhas] = useState<Trilha[]>([]);
  const [trilhaId, setTrilhaId] = useState("");
  const [volume, setVolume] = useState<VolumeTrilha>("medio");
  const [ouvindoTrilha, setOuvindoTrilha] = useState<string | null>(null);

  const [ocupado, setOcupado] = useState<"" | "arrumar" | "gerar" | "mixar">("");
  const [erro, setErro] = useState<string | null>(null);
  const [gerado, setGerado] = useState<{ url: string | null; titulo: string } | null>(null);

  const carregar = useCallback(async () => {
    const [v, u, h, t] = await Promise.all([
      mk().from("vozes").select("id, nome, origem, provedor, descricao, voice_id").eq("ativo", true).order("nome"),
      supabase.rpc("minhas_unidades", { _sistema: "marketing" }),
      mk().from("locucoes").select("id, titulo, tipo, onde, ritmo, roteiro, texto_colado, audio_path, criado_em, voz_id, vozes(nome), trilha_id, trilha_volume").order("criado_em", { ascending: false }).limit(30),
      mk().from("trilhas").select("id, nome, audio_path, origem").eq("ativo", true).order("nome"),
    ]);
    if (v.error || h.error) {
      setErroBanco("Não foi possível ler as vozes e o histórico. O banco do Marketing pode ainda não estar liberado.");
      return;
    }
    setErroBanco(null);
    const lista = (v.data ?? []) as Voz[];
    setVozes(lista);
    setVozId((atual) => (atual && lista.some((x) => x.id === atual) ? atual : lista[0]?.id ?? ""));
    setUnidades(((u.data ?? []) as Unidade[]).map((x) => ({ id: x.id, nome: x.nome })));
    setHistorico((h.data ?? []) as unknown as Locucao[]);
    const lt = t.error ? [] : ((t.data ?? []) as Trilha[]);
    setTrilhas(lt);
    setTrilhaId((atual) => (atual && !lt.some((x) => x.id === atual) ? "" : atual));
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const nomeLoja = unidades.find((u) => u.id === unidadeId)?.nome ?? "Super Mix Braz";

  async function arrumar() {
    setErro(null);
    setOcupado("arrumar");
    try {
      const r = await chamar<{ roteiro: string }>({ acao: "arrumar", texto: colado, tipo, onde, loja: nomeLoja });
      setRoteiro(r.roteiro);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado("");
    }
  }

  async function gerar() {
    setErro(null);
    setGerado(null);
    setOcupado("gerar");
    try {
      const t = titulo.trim() || roteiro.trim().split(/\s+/).slice(0, 8).join(" ");
      const r = await chamar<{ id: string; url: string | null }>({
        acao: "gerar", roteiro, titulo: t, tipo, onde, ritmo, voz_id: vozId, texto_colado: colado || null, unidade_id: unidadeId || null,
      });
      let url = r.url;
      const trilha = trilhas.find((x) => x.id === trilhaId);
      if (trilha && r.url) {
        setOcupado("mixar");
        try {
          url = await juntarMusica(r.id, r.url, trilha, volume);
        } catch (e) {
          setErro(`A locução foi salva só com a voz. A música não entrou: ${(e as Error).message}`);
        }
      }
      setGerado({ url, titulo: t });
      carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado("");
    }
  }

  async function ouvirTrilha() {
    const trilha = trilhas.find((x) => x.id === trilhaId);
    if (!trilha) return;
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(trilha.audio_path, 60 * 30);
    setOuvindoTrilha(data?.signedUrl ?? null);
  }

  function reutilizar(l: Locucao) {
    setTipo(l.tipo);
    setOnde(l.onde);
    setRitmo(l.ritmo);
    setTitulo(l.titulo);
    setColado(l.texto_colado ?? "");
    setRoteiro(l.roteiro);
    if (l.voz_id && vozes.some((v) => v.id === l.voz_id)) setVozId(l.voz_id);
    setTrilhaId(l.trilha_id && trilhas.some((x) => x.id === l.trilha_id) ? l.trilha_id : "");
    if (l.trilha_volume) setVolume(l.trilha_volume);
    setGerado(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const tamanho = roteiro.trim().length;
  const podeGerar = !!vozId && tamanho > 0 && tamanho <= MAX && !ocupado;

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="titulo text-xl">Locutor de Supermercado</h2>
          <p className="mt-1 text-sm text-muted-foreground">Cole o texto, arrume como locução e gere o áudio.</p>
        </div>
        {podeVozes && <button className="botao-secundario" onClick={() => irPara("/marketing/vozes")}>Vozes e trilhas</button>}
      </div>

      {erroBanco && <Aviso tipo="alerta">{erroBanco}</Aviso>}

      <section className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6">
        <Escolha rotulo="Tipo de locução" opcoes={TIPOS} valor={tipo} mudar={setTipo} />
        <Escolha rotulo="Onde vai tocar?" opcoes={ONDES} valor={onde} mudar={setOnde} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Escolha rotulo="Ritmo" opcoes={RITMOS} valor={ritmo} mudar={setRitmo} />
          <label className="block sm:col-span-2">
            <span className="titulo mb-1.5 block text-xs">Voz</span>
            {vozes.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                Nenhuma voz cadastrada.{" "}
                {podeVozes ? <button className="font-bold text-primary underline" onClick={() => irPara("/marketing/vozes")}>Cadastrar voz</button> : "Peça ao administrador."}
              </p>
            ) : (
              <select className="campo" value={vozId} onChange={(e) => setVozId(e.target.value)}>
                {vozes.map((v) => (
                  <option key={v.id} value={v.id}>{v.nome}{v.origem === "modelada" ? " (voz modelada)" : GRATIS.includes(v.provedor) ? " (grátis)" : ""}</option>
                ))}
              </select>
            )}
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block sm:col-span-2">
            <span className="titulo mb-1.5 block text-xs">Música de fundo</span>
            {trilhas.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                Nenhuma música cadastrada.{" "}
                {podeVozes ? <button className="font-bold text-primary underline" onClick={() => irPara("/marketing/vozes")}>Cadastrar música</button> : "Peça ao administrador."}
              </p>
            ) : (
              <div className="flex gap-2">
                <select className="campo" value={trilhaId} onChange={(e) => { setTrilhaId(e.target.value); setOuvindoTrilha(null); }}>
                  <option value="">Sem música (só a voz)</option>
                  {trilhas.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
                </select>
                {trilhaId && <button className="botao-secundario shrink-0 px-3" onClick={ouvirTrilha}>Ouvir</button>}
              </div>
            )}
            {ouvindoTrilha && <audio className="mt-2 w-full" controls autoPlay src={ouvindoTrilha} />}
          </label>
          {trilhaId && <Escolha rotulo="Volume da música" opcoes={VOLUMES} valor={volume} mudar={(v) => setVolume(v as VolumeTrilha)} />}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="titulo mb-1.5 block text-xs">Nome da locução</span>
            <input className="campo" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Ofertas do fim de semana" maxLength={120} />
          </label>
          {unidades.length > 0 && (
            <label className="block">
              <span className="titulo mb-1.5 block text-xs">Loja</span>
              <select className="campo" value={unidadeId} onChange={(e) => setUnidadeId(e.target.value)}>
                <option value="">Todas / não informar</option>
                {unidades.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
              </select>
            </label>
          )}
        </div>

        <label className="block">
          <span className="titulo mb-1.5 block text-xs">1. Cole o texto aqui</span>
          <textarea
            className="campo min-h-40 font-mono text-sm"
            value={colado}
            onChange={(e) => setColado(e.target.value)}
            placeholder={"Cole do jeito que tiver: lista de ofertas, mensagem do WhatsApp, aviso…\nEx.: Picanha kg 59,90 / Coca 2L 8,99 / Pão francês saindo agora"}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="botao-primario" disabled={!colado.trim() || !!ocupado} onClick={arrumar}>
            {ocupado === "arrumar" ? "Arrumando…" : "Arrumar como locutor (IA)"}
          </button>
          <button className="botao-secundario" disabled={!colado.trim() || !!ocupado} onClick={() => setRoteiro(colado.trim())}>Usar como está</button>
        </div>

        <label className="block">
          <span className="titulo mb-1.5 block text-xs">2. Texto que a voz vai falar (confira e corrija)</span>
          <textarea
            className="campo min-h-48"
            value={roteiro}
            onChange={(e) => setRoteiro(e.target.value)}
            placeholder="O roteiro aparece aqui. Você pode escrever ou corrigir à vontade. Escreva preços como se fala: quatro e noventa e nove."
          />
          <span className={`mt-1 block text-right text-xs ${tamanho > MAX ? "font-bold text-red-600" : "text-muted-foreground"}`}>
            {tamanho.toLocaleString("pt-BR")} / {MAX.toLocaleString("pt-BR")} letras
          </span>
        </label>

        {erro && <Aviso tipo="erro">{erro}</Aviso>}

        <button className="botao-primario w-full sm:w-auto" disabled={!podeGerar} onClick={gerar}>
          {ocupado === "gerar" ? "Gerando a voz…" : ocupado === "mixar" ? "Juntando a música…" : "3. Gerar locução"}
        </button>

        {gerado && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-4">
            <p className="titulo text-sm">Pronto: {gerado.titulo}</p>
            {gerado.url ? (
              <>
                <audio className="mt-3 w-full" controls autoPlay src={gerado.url} />
                <a className="botao-secundario mt-3" href={gerado.url} download={`${arquivoSeguro(gerado.titulo)}.mp3`}>Baixar MP3</a>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">Salvo no histórico abaixo.</p>
            )}
          </div>
        )}
      </section>

      <Historico itens={historico} reutilizar={reutilizar} />
    </main>
  );
}

function Historico({ itens, reutilizar }: { itens: Locucao[]; reutilizar: (l: Locucao) => void }) {
  const [tocando, setTocando] = useState<{ id: string; url: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function abrir(l: Locucao, baixar = false) {
    setErro(null);
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(l.audio_path, 60 * 60, baixar ? { download: `${arquivoSeguro(l.titulo)}.mp3` } : undefined);
    if (error || !data) {
      setErro("Não foi possível abrir o áudio.");
      return;
    }
    if (baixar) window.location.href = data.signedUrl;
    else setTocando({ id: l.id, url: data.signedUrl });
  }

  return (
    <section className="mt-8">
      <h3 className="titulo mb-3 text-base">Minhas locuções</h3>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma locução ainda.</p>
      ) : (
        <ul className="space-y-2">
          {itens.map((l) => (
            <li key={l.id} className="rounded-lg border border-border bg-card p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold leading-tight">{l.titulo}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {new Date(l.criado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}
                    {" · "}{TIPOS.find((t) => t.v === l.tipo)?.t}
                    {" · "}{ONDES.find((o) => o.v === l.onde)?.t}
                    {l.vozes?.nome ? ` · ${l.vozes.nome}` : ""}
                    {l.trilha_id ? " · com música" : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button className="botao-secundario px-3 py-2" onClick={() => abrir(l)}>Ouvir</button>
                  <button className="botao-secundario px-3 py-2" onClick={() => abrir(l, true)}>Baixar</button>
                  <button className="botao-secundario px-3 py-2" onClick={() => reutilizar(l)}>Usar de novo</button>
                </div>
              </div>
              {tocando?.id === l.id && <audio className="mt-3 w-full" controls autoPlay src={tocando.url} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ================================================================= VOZES

interface VozPronta { provedor: Provedor; voice_id: string; nome: string; descricao: string; amostra: string | null }
const chaveVoz = (v: { provedor: string; voice_id: string }) => `${v.provedor}:${v.voice_id}`;

function Vozes() {
  const [vozes, setVozes] = useState<Voz[]>([]);
  const [erroBanco, setErroBanco] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const carregar = useCallback(async () => {
    const { data, error } = await mk().from("vozes").select("id, nome, origem, provedor, descricao, voice_id").eq("ativo", true).order("nome");
    if (error) setErroBanco("Não foi possível ler as vozes. O banco do Marketing pode ainda não estar liberado.");
    else {
      setErroBanco(null);
      setVozes((data ?? []) as Voz[]);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function remover(v: Voz) {
    const aviso = v.origem === "modelada"
      ? `Remover a voz "${v.nome}"? Ela também será apagada na ElevenLabs. As locuções já feitas continuam no histórico.`
      : `Tirar a voz "${v.nome}" da lista? As locuções já feitas continuam no histórico.`;
    if (!window.confirm(aviso)) return;
    setMsg(null);
    try {
      await chamar({ acao: "excluir_voz", id: v.id });
      setMsg({ tipo: "ok", texto: `Voz "${v.nome}" removida.` });
      carregar();
    } catch (e) {
      setMsg({ tipo: "erro", texto: (e as Error).message });
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="titulo text-xl">Vozes e trilhas</h2>
          <p className="mt-1 text-sm text-muted-foreground">As vozes e as músicas de fundo que aparecem para escolher no Locutor.</p>
        </div>
        <button className="botao-secundario" onClick={() => irPara("/marketing/locutor")}>Ir para o Locutor</button>
      </div>

      {erroBanco && <Aviso tipo="alerta">{erroBanco}</Aviso>}
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}

      <section className="rounded-xl border border-border bg-card p-4 sm:p-6">
        <h3 className="titulo mb-3 text-base">Vozes cadastradas</h3>
        {vozes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma voz ainda. Modele uma voz ou adicione uma pronta abaixo.</p>
        ) : (
          <ul className="divide-y divide-border">
            {vozes.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-bold leading-tight">{v.nome}</p>
                  <p className="text-xs text-muted-foreground">{v.origem === "modelada" ? `Voz modelada${v.descricao ? ` · ${v.descricao}` : ""}` : v.descricao || (GRATIS.includes(v.provedor) ? `Grátis (${NOME_PROVEDOR[v.provedor]})` : "ElevenLabs")}</p>
                </div>
                <button className="botao-secundario px-3 py-2" onClick={() => remover(v)}>Remover</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Trilhas />
      <ModelarVoz aoCriar={(texto) => { setMsg({ tipo: "ok", texto }); carregar(); }} />
      <VozesProntas jaTem={new Set(vozes.map(chaveVoz))} aoAdicionar={(texto) => { setMsg({ tipo: "ok", texto }); carregar(); }} />
    </main>
  );
}

function ModelarVoz({ aoCriar }: { aoCriar: (msg: string) => void }) {
  const [nome, setNome] = useState("");
  const [dono, setDono] = useState("");
  const [confirmo, setConfirmo] = useState(false);
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const gravador = useRef<MediaRecorder | null>(null);
  const relogio = useRef<number | null>(null);
  const entrada = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => {
    if (relogio.current) window.clearInterval(relogio.current);
    gravador.current?.stream.getTracks().forEach((t) => t.stop());
  }, []);

  async function gravar() {
    setErro(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const partes: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && partes.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (relogio.current) window.clearInterval(relogio.current);
        const tipo = rec.mimeType || "audio/webm";
        const ext = tipo.includes("mp4") ? "m4a" : tipo.includes("ogg") ? "ogg" : "webm";
        const f = new File(partes, `gravacao-${new Date().toISOString().slice(11, 19).replace(/:/g, "")}.${ext}`, { type: tipo });
        setArquivos((a) => [...a, f].slice(0, 5));
        setGravando(false);
      };
      gravador.current = rec;
      rec.start();
      setSegundos(0);
      setGravando(true);
      relogio.current = window.setInterval(() => setSegundos((s) => s + 1), 1000);
    } catch {
      setErro("Não foi possível usar o microfone. Libere o microfone no navegador ou envie um arquivo de áudio.");
    }
  }

  async function enviar() {
    setErro(null);
    setEnviando(true);
    try {
      const form = new FormData();
      form.append("acao", "modelar_voz");
      form.append("nome", nome.trim());
      form.append("autorizado_por", dono.trim());
      form.append("confirmo", confirmo ? "sim" : "nao");
      for (const f of arquivos) form.append("arquivos", f, f.name);
      const r = await chamar<{ precisa_verificar?: boolean }>(form);
      setNome("");
      setDono("");
      setConfirmo(false);
      setArquivos([]);
      aoCriar(r.precisa_verificar
        ? `Voz "${nome.trim()}" criada. A ElevenLabs pediu verificação: confira no site deles antes de usar.`
        : `Voz "${nome.trim()}" criada. Já pode escolher no Locutor.`);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  const pronto = nome.trim() && dono.trim() && confirmo && arquivos.length > 0 && !enviando && !gravando;

  return (
    <section className="mt-6 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div>
        <h3 className="titulo text-base">Modelar uma voz nova</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Envie de 1 a 3 minutos de fala limpa (sem música, sem barulho, uma pessoa só). Quanto melhor o áudio, mais parecida fica a voz.
          Precisa do plano pago da ElevenLabs (as vozes grátis não modelam voz).
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="titulo mb-1.5 block text-xs">Nome da voz</span>
          <input className="campo" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Voz Super Mix" maxLength={60} />
        </label>
        <label className="block">
          <span className="titulo mb-1.5 block text-xs">Dono da voz (quem autorizou)</span>
          <input className="campo" value={dono} onChange={(e) => setDono(e.target.value)} placeholder="Nome completo da pessoa" maxLength={120} />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={entrada}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.webm"
          multiple
          className="hidden"
          onChange={(e) => {
            const novos = Array.from(e.target.files ?? []);
            setArquivos((a) => [...a, ...novos].slice(0, 5));
            e.target.value = "";
          }}
        />
        <button className="botao-secundario" disabled={gravando || arquivos.length >= 5} onClick={() => entrada.current?.click()}>Escolher áudio</button>
        {gravando ? (
          <button className="botao-primario" onClick={() => gravador.current?.stop()}>Parar gravação ({segundos}s)</button>
        ) : (
          <button className="botao-secundario" disabled={arquivos.length >= 5} onClick={gravar}>Gravar agora</button>
        )}
      </div>

      {arquivos.length > 0 && (
        <ul className="space-y-2">
          {arquivos.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <span className="truncate">{f.name} · {(f.size / 1024 / 1024).toFixed(1)} MB</span>
              <button className="text-xs font-bold text-red-600" onClick={() => setArquivos((a) => a.filter((_, j) => j !== i))}>Tirar</button>
            </li>
          ))}
        </ul>
      )}

      <label className="flex items-start gap-2 rounded-lg bg-muted p-3 text-sm">
        <input type="checkbox" className="mt-1 size-4" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
        <span>
          Confirmo que a pessoa dona desta voz <b>autorizou</b> o uso dela nas locuções do Super Mix Braz
          (de preferência por escrito). Não é voz de artista, locutor famoso ou de outra pessoa sem permissão.
        </span>
      </label>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <button className="botao-primario" disabled={!pronto} onClick={enviar}>{enviando ? "Modelando a voz…" : "Modelar voz"}</button>
    </section>
  );
}

function VozesProntas({ jaTem, aoAdicionar }: { jaTem: Set<string>; aoAdicionar: (msg: string) => void }) {
  const [lista, setLista] = useState<VozPronta[] | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [avisos, setAvisos] = useState<string[]>([]);
  const [amostras, setAmostras] = useState<Record<string, string>>({});
  const [gerandoAmostra, setGerandoAmostra] = useState("");

  async function buscar() {
    setErro(null);
    setCarregando(true);
    try {
      const r = await chamar<{ vozes: VozPronta[]; avisos?: string[] }>({ acao: "vozes_prontas" });
      setLista(r.vozes);
      setAvisos(r.avisos ?? []);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }

  async function ouvir(v: VozPronta) {
    setErro(null);
    setGerandoAmostra(chaveVoz(v));
    try {
      const r = await chamar<{ audio: string }>({ acao: "amostra", provedor: v.provedor, voice_id: v.voice_id });
      setAmostras((a) => ({ ...a, [chaveVoz(v)]: r.audio }));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerandoAmostra("");
    }
  }

  async function adicionar(v: VozPronta) {
    setErro(null);
    const nome = (nomes[chaveVoz(v)] ?? v.nome).trim() || v.nome;
    try {
      await chamar({ acao: "adicionar_voz", provedor: v.provedor, voice_id: v.voice_id, nome, descricao: v.descricao || null });
      aoAdicionar(`Voz "${nome}" adicionada.`);
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <section className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-6">
      <h3 className="titulo text-base">Vozes prontas</h3>
      <p className="mt-1 text-sm text-muted-foreground">Ouça a amostra e adicione as que quiser usar. As do Google e da Azure são grátis (dentro do limite do mês).</p>
      {erro && <div className="mt-3"><Aviso tipo="erro">{erro}</Aviso></div>}
      {avisos.map((a) => <div key={a} className="mt-3"><Aviso tipo="alerta">{a}</Aviso></div>)}
      {lista === null ? (
        <button className="botao-secundario mt-4" disabled={carregando} onClick={buscar}>{carregando ? "Carregando…" : "Ver vozes prontas"}</button>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {lista.map((v) => (
            <li key={chaveVoz(v)} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="font-bold leading-tight">{v.nome}</p>
                {v.descricao && <p className="text-xs text-muted-foreground">{v.descricao}</p>}
                {(v.amostra || amostras[chaveVoz(v)]) ? (
                  <audio className="mt-2 h-9 w-full max-w-xs" controls preload="none" autoPlay={!!amostras[chaveVoz(v)]} src={v.amostra ?? amostras[chaveVoz(v)]} />
                ) : (
                  <button className="mt-2 text-xs font-bold text-primary underline" disabled={!!gerandoAmostra} onClick={() => ouvir(v)}>
                    {gerandoAmostra === chaveVoz(v) ? "Gerando amostra…" : "Ouvir amostra"}
                  </button>
                )}
              </div>
              {jaTem.has(chaveVoz(v)) ? (
                <span className="titulo text-xs text-primary">Já cadastrada</span>
              ) : (
                <div className="flex gap-2">
                  <input
                    className="campo w-44 py-2 text-sm"
                    value={nomes[chaveVoz(v)] ?? v.nome}
                    onChange={(e) => setNomes((n) => ({ ...n, [chaveVoz(v)]: e.target.value }))}
                    aria-label="Nome da voz"
                  />
                  <button className="botao-secundario px-3 py-2" onClick={() => adicionar(v)}>Adicionar</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ================================================================= MÚSICA DE FUNDO

/** Baixa a voz e a trilha, mistura no navegador e manda o MP3 final para o servidor guardar. */
async function juntarMusica(id: string, urlVoz: string, trilha: Trilha, volume: VolumeTrilha): Promise<string | null> {
  const { data: link, error } = await supabase.storage.from(BUCKET).createSignedUrl(trilha.audio_path, 60 * 10);
  if (error || !link) throw new Error("não foi possível abrir a música.");
  const [voz, musica] = await Promise.all([
    fetch(urlVoz).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("não foi possível baixar a voz.")))),
    fetch(link.signedUrl).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("não foi possível baixar a música.")))),
  ]);
  let mp3: Blob;
  try {
    mp3 = await mixar(voz, musica, volume);
  } catch {
    throw new Error("o navegador não conseguiu ler a música (use um MP3 comum).");
  }
  const form = new FormData();
  form.append("acao", "salvar_mix");
  form.append("id", id);
  form.append("trilha_id", trilha.id);
  form.append("trilha_volume", volume);
  form.append("arquivo", new File([mp3], "locucao.mp3", { type: "audio/mpeg" }));
  const r = await chamar<{ url: string | null }>(form);
  return r.url;
}

function Trilhas() {
  const [lista, setLista] = useState<Trilha[]>([]);
  const [nome, setNome] = useState("");
  const [origem, setOrigem] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [confirmo, setConfirmo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [tocando, setTocando] = useState<{ id: string; url: string } | null>(null);
  const entrada = useRef<HTMLInputElement | null>(null);

  const carregar = useCallback(async () => {
    const { data, error } = await mk().from("trilhas").select("id, nome, audio_path, origem").eq("ativo", true).order("nome");
    if (!error) setLista((data ?? []) as Trilha[]);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function enviar() {
    if (!arquivo) return;
    setMsg(null);
    setEnviando(true);
    try {
      const id = crypto.randomUUID();
      const ext = (arquivo.name.match(/\.(mp3|wav|m4a|ogg)$/i)?.[1] ?? "mp3").toLowerCase();
      const caminho = `trilhas/${id}.${ext}`;
      const up = await supabase.storage.from(BUCKET).upload(caminho, arquivo, { contentType: arquivo.type || "audio/mpeg" });
      if (up.error) throw new Error("Não foi possível enviar a música. Tente de novo.");
      const { error } = await mk().from("trilhas").insert({ id, nome: nome.trim(), audio_path: caminho, origem: origem.trim() || null });
      if (error) throw new Error("A música subiu, mas não foi possível cadastrar. Tente de novo.");
      setMsg({ tipo: "ok", texto: `Música "${nome.trim()}" cadastrada. Já aparece no Locutor.` });
      setNome("");
      setOrigem("");
      setArquivo(null);
      setConfirmo(false);
      carregar();
    } catch (e) {
      setMsg({ tipo: "erro", texto: (e as Error).message });
    } finally {
      setEnviando(false);
    }
  }

  async function ouvir(t: Trilha) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrl(t.audio_path, 60 * 30);
    if (data) setTocando({ id: t.id, url: data.signedUrl });
  }

  async function remover(t: Trilha) {
    if (!window.confirm(`Tirar a música "${t.nome}" da lista? As locuções já feitas com ela continuam iguais.`)) return;
    const { error } = await mk().from("trilhas").update({ ativo: false }).eq("id", t.id);
    if (error) setMsg({ tipo: "erro", texto: "Não foi possível remover a música." });
    else carregar();
  }

  const tamanhoOk = !arquivo || arquivo.size <= 20 * 1024 * 1024;
  const pronto = !!nome.trim() && !!arquivo && tamanhoOk && confirmo && !enviando;

  return (
    <section className="mt-6 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div>
        <h3 className="titulo text-base">Músicas de fundo</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          A música entra antes da voz, abaixa enquanto o locutor fala e some no final. Use só música livre para uso comercial
          (por exemplo, <a className="font-bold text-primary underline" href="https://pixabay.com/pt/music/" target="_blank" rel="noreferrer">Pixabay Music</a>).
        </p>
      </div>
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      {lista.length > 0 && (
        <ul className="divide-y divide-border">
          {lista.map((t) => (
            <li key={t.id} className="py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold leading-tight">{t.nome}</p>
                  {t.origem && <p className="text-xs text-muted-foreground">{t.origem}</p>}
                </div>
                <div className="flex gap-2">
                  <button className="botao-secundario px-3 py-2" onClick={() => ouvir(t)}>Ouvir</button>
                  <button className="botao-secundario px-3 py-2" onClick={() => remover(t)}>Remover</button>
                </div>
              </div>
              {tocando?.id === t.id && <audio className="mt-2 w-full" controls autoPlay src={tocando.url} />}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="titulo mb-1.5 block text-xs">Nome da música</span>
          <input className="campo" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Animada, Natal, Calma" maxLength={60} />
        </label>
        <label className="block">
          <span className="titulo mb-1.5 block text-xs">De onde veio (opcional)</span>
          <input className="campo" value={origem} onChange={(e) => setOrigem(e.target.value)} placeholder="Ex.: Pixabay Music – nome do autor" maxLength={160} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={entrada}
          type="file"
          accept="audio/mpeg,.mp3,.wav,.m4a,.ogg"
          className="hidden"
          onChange={(e) => {
            setArquivo(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <button className="botao-secundario" onClick={() => entrada.current?.click()}>Escolher música</button>
        {arquivo && (
          <span className={`text-sm ${tamanhoOk ? "" : "font-bold text-red-600"}`}>
            {arquivo.name} · {(arquivo.size / 1024 / 1024).toFixed(1)} MB{tamanhoOk ? "" : " (máximo 20 MB)"}
          </span>
        )}
      </div>
      <label className="flex items-start gap-2 rounded-lg bg-muted p-3 text-sm">
        <input type="checkbox" className="mt-1 size-4" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
        <span>Confirmo que esta música é <b>livre para uso comercial</b> (não é música de artista, de rádio ou de outra propaganda).</span>
      </label>
      <button className="botao-primario" disabled={!pronto} onClick={enviar}>{enviando ? "Enviando…" : "Cadastrar música"}</button>
    </section>
  );
}

// ================================================================= peças

function Escolha({ rotulo, opcoes, valor, mudar }: { rotulo: string; opcoes: { v: string; t: string; d?: string }[]; valor: string; mudar: (v: string) => void }) {
  return (
    <div>
      <span className="titulo mb-1.5 block text-xs">{rotulo}</span>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={rotulo}>
        {opcoes.map((o) => (
          <button
            key={o.v}
            role="radio"
            aria-checked={valor === o.v}
            onClick={() => mudar(o.v)}
            className={`rounded-lg border px-3 py-2 text-left text-sm transition ${valor === o.v ? "border-primary bg-primary/10 font-bold text-primary" : "border-border bg-card hover:bg-muted"}`}
          >
            {o.t}
            {o.d && <span className="block text-xs font-normal text-muted-foreground">{o.d}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function Aviso({ tipo, children }: { tipo: "ok" | "erro" | "alerta"; children: ReactNode }) {
  const cor = tipo === "ok" ? "border-green-300 bg-green-50 text-green-900" : tipo === "erro" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900";
  return <div className={`mb-4 rounded-lg border p-3 text-sm ${cor}`}>{children}</div>;
}

const arquivoSeguro = (t: string) =>
  t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "locucao";

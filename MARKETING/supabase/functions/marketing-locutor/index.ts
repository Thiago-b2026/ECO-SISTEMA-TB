// Função do LOCUTOR DE SUPERMERCADO (quadro Marketing do Portal).
// Guarda as chaves no servidor: o navegador nunca vê a da ElevenLabs nem a da IA.
// Segredos (o usuário define com "supabase secrets set"):
//   GOOGLE_TTS_API_KEY  – vozes GRÁTIS do Google Cloud Text-to-Speech (faixa grátis mensal) – a usada hoje
//   AZURE_SPEECH_KEY + AZURE_SPEECH_REGION – vozes GRÁTIS da Microsoft (faixa grátis F0, uso comercial ok)
//   ELEVENLABS_API_KEY  – vozes da ElevenLabs e modelar voz (plano pago; opcional)
//   ANTHROPIC_API_KEY   – só para o botão "Arrumar como locutor" (opcional)
// SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY já vêm do Supabase.
//
// Ações (JSON { acao, ... } ou multipart para "modelar_voz"):
//   arrumar       { texto, tipo, onde, loja? }            → { roteiro }
//   gerar         { roteiro, titulo, tipo, onde, ritmo, voz_id, texto_colado?, unidade_id? } → { id, url }
//   vozes_prontas {}                                       → { vozes: [{ provedor, voice_id, nome, descricao, amostra }], avisos }
//   amostra       { provedor, voice_id }                   → { audio: "data:audio/mpeg;base64,..." }
//   adicionar_voz { provedor, voice_id, nome, descricao? } → { voz }
//   modelar_voz   multipart: nome, autorizado_por, descricao?, arquivos (1 a 5 áudios) → { voz }
//   excluir_voz   { id }                                   → { ok }
//   salvar_mix    multipart: id, trilha_id, trilha_volume, arquivo (MP3 voz + música, mixado no navegador) → { url }
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import Anthropic from "npm:@anthropic-ai/sdk";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const env = (nome: string) => Deno.env.get(nome) ?? "";
const ELEVEN = "https://api.elevenlabs.io/v1";
const BUCKET = "marketing-audios";
const MAX_CARACTERES = 5000;

// Ritmo → velocidade da voz (ElevenLabs: 1 = normal; Azure: porcentagem no SSML)
const VELOCIDADE: Record<string, number> = { calmo: 0.92, normal: 1.0, acelerado: 1.12 };
const PROVEDORES = ["google", "azure", "elevenlabs"] as const;
const ehProvedor = (v: unknown): v is Provedor => PROVEDORES.includes(v as Provedor);
type Provedor = (typeof PROVEDORES)[number];

class Erro extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

function admin() {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

/** Confere o login e se a pessoa pode abrir a tela (admin pode tudo). */
async function exigirTela(req: Request, tela: string) {
  const usuario = createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false },
  });
  const { data, error } = await usuario.auth.getUser();
  if (error || !data.user) throw new Erro("Faça login novamente.", 401);
  const { data: pode } = await usuario.rpc("pode_ver_tela", { _codigo: tela });
  if (pode !== true) throw new Erro("Você não tem acesso a esta função. Peça ao administrador.", 403);
  return data.user;
}

function chaveEleven() {
  const k = env("ELEVENLABS_API_KEY");
  if (!k) throw new Erro("A voz ainda não foi configurada (falta a chave da ElevenLabs no servidor).", 503);
  return k;
}

async function erroEleven(r: Response): Promise<never> {
  let detalhe = "";
  try {
    const j = await r.json();
    detalhe = typeof j?.detail === "string" ? j.detail : j?.detail?.message ?? JSON.stringify(j?.detail ?? j);
  } catch { /* sem corpo */ }
  if (r.status === 401) throw new Erro("A chave da ElevenLabs foi recusada. Confira a chave no servidor.", 502);
  if (r.status === 429) throw new Erro("A ElevenLabs está ocupada ou o limite do plano acabou. Tente daqui a pouco.", 502);
  throw new Erro(`A ElevenLabs recusou o pedido (${r.status}). ${detalhe}`.trim(), 502);
}

// ---------------------------------------------------------------- arrumar (IA)
const INSTRUCOES = `Você escreve textos de locução para supermercado brasileiro (Super Mix Braz).
Recebe um texto colado (lista de ofertas, mensagem de WhatsApp, aviso) e devolve SOMENTE o texto que o locutor vai falar, pronto para uma voz sintética ler em português do Brasil.
Regras:
- Tom animado, simpático e direto, como locutor de loja. Frases curtas.
- Escreva preços por extenso do jeito falado: "R$ 4,99" vira "quatro e noventa e nove"; "R$ 10,00" vira "dez reais".
- Unidades por extenso: "kg" → "o quilo", "un" → "a unidade", "L" → "litro", "g" → "gramas", "cx" → "a caixa", "pct" → "o pacote".
- Expanda siglas e abreviações que uma voz leria errado. Se não souber o que uma sigla significa, deixe o nome como está.
- Não invente produto, preço, data nem condição que não esteja no texto. Mantenha todos os itens.
- Sem emojis, sem marcadores, sem títulos, sem aspas, sem comentários seus. Só o texto falado, em parágrafos.
- Termine com uma chamada curta (ex.: "Aproveite!") quando fizer sentido.`;

async function arrumar(corpo: any) {
  const texto = String(corpo.texto ?? "").trim();
  if (!texto) throw new Erro("Cole o texto primeiro.");
  if (texto.length > 8000) throw new Erro("O texto está muito grande (máximo 8.000 letras).");
  if (!env("ANTHROPIC_API_KEY")) throw new Erro("A IA ainda não foi configurada no servidor. Use \"Usar como está\".", 503);

  const tipo = ({ promocao: "promoção com ofertas", comunicado: "comunicado aos clientes", aviso: "aviso rápido dentro da loja" } as Record<string, string>)[corpo.tipo] ?? "promoção";
  const onde = corpo.onde === "externa"
    ? `Vai tocar no CARRO DE SOM (na rua): comece chamando para a loja${corpo.loja ? ` "${corpo.loja}"` : ""} e repita o nome da loja no final.`
    : "Vai tocar DENTRO DA LOJA: não precisa dizer endereço; pode começar com \"Atenção, clientes\" ou parecido.";

  const client = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  const resposta = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low" },
    system: INSTRUCOES,
    messages: [{ role: "user", content: `Tipo: ${tipo}.\n${onde}\n\nTexto colado:\n<texto>\n${texto}\n</texto>` }],
  } as any);
  if (resposta.stop_reason === "refusal") throw new Erro("A IA não conseguiu arrumar este texto. Escreva o roteiro à mão.", 422);
  const roteiro = resposta.content
    .filter((b: any) => b.type === "text")
    .map((b: any) => b.text)
    .join("\n")
    .trim();
  if (!roteiro) throw new Erro("A IA não devolveu texto. Tente de novo.", 502);
  return { roteiro };
}

// ---------------------------------------------------------------- gerar (voz)
async function gerar(corpo: any, userId: string) {
  const roteiro = String(corpo.roteiro ?? "").trim();
  const titulo = String(corpo.titulo ?? "").trim() || roteiro.slice(0, 60);
  if (!roteiro) throw new Erro("O roteiro está vazio.");
  if (roteiro.length > MAX_CARACTERES) throw new Erro(`O roteiro passou de ${MAX_CARACTERES} letras. Divida em duas locuções.`);
  const tipo = ["promocao", "comunicado", "aviso"].includes(corpo.tipo) ? corpo.tipo : "promocao";
  const onde = corpo.onde === "externa" ? "externa" : "loja";
  const ritmo = VELOCIDADE[corpo.ritmo] ? corpo.ritmo : "normal";

  const db = admin();
  const { data: voz } = await db.schema("marketing").from("vozes").select("id, voice_id, provedor, ativo").eq("id", corpo.voz_id).maybeSingle();
  if (!voz || !voz.ativo) throw new Erro("Escolha uma voz.");
  const audio = await falar(voz.provedor as Provedor, voz.voice_id, roteiro, ritmo);

  const id = crypto.randomUUID();
  const mes = new Date().toISOString().slice(0, 7);
  const caminho = `locucoes/${mes}/${id}.mp3`;
  const up = await db.storage.from(BUCKET).upload(caminho, audio, { contentType: "audio/mpeg" });
  if (up.error) throw new Erro("Não foi possível guardar o áudio. Tente de novo.", 500);

  const { error } = await db.schema("marketing").from("locucoes").insert({
    id,
    unidade_id: corpo.unidade_id || null,
    tipo,
    onde,
    ritmo,
    titulo,
    texto_colado: corpo.texto_colado ? String(corpo.texto_colado).slice(0, 8000) : null,
    roteiro,
    voz_id: voz.id,
    audio_path: caminho,
    caracteres: roteiro.length,
    criado_por: userId,
  });
  if (error) {
    await db.storage.from(BUCKET).remove([caminho]);
    throw new Erro("Não foi possível salvar a locução. Tente de novo.", 500);
  }
  const { data: link } = await db.storage.from(BUCKET).createSignedUrl(caminho, 60 * 60);
  return { id, url: link?.signedUrl ?? null };
}

// ---------------------------------------------------------------- texto → MP3 (cada serviço)
async function falar(provedor: Provedor, voiceId: string, texto: string, ritmo: string): Promise<Uint8Array> {
  if (provedor === "google") return falarGoogle(voiceId, texto, ritmo);
  return provedor === "azure" ? falarAzure(voiceId, texto, ritmo) : falarEleven(voiceId, texto, ritmo);
}

async function falarEleven(voiceId: string, texto: string, ritmo: string) {
  const r = await fetch(`${ELEVEN}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": chaveEleven(), "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({
      text: texto,
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.45,
        similarity_boost: 0.8,
        style: ritmo === "acelerado" ? 0.45 : 0.3,
        use_speaker_boost: true,
        speed: VELOCIDADE[ritmo] ?? 1,
      },
    }),
  });
  if (!r.ok) await erroEleven(r);
  return new Uint8Array(await r.arrayBuffer());
}

function azure() {
  const chave = env("AZURE_SPEECH_KEY");
  const regiao = env("AZURE_SPEECH_REGION");
  if (!chave || !regiao) throw new Erro("As vozes grátis ainda não foram configuradas (falta a chave da Azure no servidor).", 503);
  return { chave, base: `https://${regiao}.tts.speech.microsoft.com/cognitiveservices` };
}

async function erroAzure(r: Response): Promise<never> {
  if (r.status === 401 || r.status === 403) throw new Erro("A chave da Azure foi recusada. Confira a chave e a região no servidor.", 502);
  if (r.status === 429) throw new Erro("O limite grátis da Azure foi atingido ou está ocupado. Tente daqui a pouco.", 502);
  const detalhe = (await r.text().catch(() => "")).slice(0, 200);
  throw new Erro(`A Azure recusou o pedido (${r.status}). ${detalhe}`.trim(), 502);
}

const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const RITMO_AZURE: Record<string, string> = { calmo: "-8%", normal: "+0%", acelerado: "+12%" };

async function falarAzure(voiceId: string, texto: string, ritmo: string) {
  const { chave, base } = azure();
  if (!/^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9:]+$/.test(voiceId)) throw new Erro("Voz da Azure inválida.");
  // parágrafos viram pausas curtas
  const corpo = texto.split(/\n\s*\n/).map((p) => xml(p.trim())).filter(Boolean).join('<break time="500ms"/>');
  const ssml = `<speak version="1.0" xml:lang="pt-BR"><voice name="${voiceId}"><prosody rate="${RITMO_AZURE[ritmo] ?? "+0%"}">${corpo}</prosody></voice></speak>`;
  const r = await fetch(`${base}/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": chave,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-48khz-192kbitrate-mono-mp3",
      "User-Agent": "eco-sistema-tb-locutor",
    },
    body: ssml,
  });
  if (!r.ok) await erroAzure(r);
  return new Uint8Array(await r.arrayBuffer());
}

// ---- Google Cloud Text-to-Speech (chave de API restrita à Text-to-Speech API)
const GOOGLE = "https://texttospeech.googleapis.com/v1";
const RITMO_GOOGLE: Record<string, number> = { calmo: 0.92, normal: 1.0, acelerado: 1.12 };

function chaveGoogle() {
  const k = env("GOOGLE_TTS_API_KEY");
  if (!k) throw new Erro("As vozes grátis ainda não foram configuradas (falta a chave do Google no servidor).", 503);
  return k;
}

async function erroGoogle(r: Response): Promise<never> {
  let detalhe = "";
  try {
    detalhe = (await r.json())?.error?.message ?? "";
  } catch { /* sem corpo */ }
  if (r.status === 400 && /API key/i.test(detalhe)) throw new Erro("A chave do Google foi recusada. Confira a chave no servidor.", 502);
  if (r.status === 403) throw new Erro(`O Google negou o acesso: confira se a "Cloud Text-to-Speech API" está ativada e a cobrança do projeto ligada. ${detalhe}`.trim(), 502);
  if (r.status === 429) throw new Erro("O limite do Google foi atingido ou está ocupado. Tente daqui a pouco.", 502);
  throw new Erro(`O Google recusou o pedido (${r.status}). ${detalhe}`.trim(), 502);
}

/** O Google aceita até 5.000 bytes por pedido: divide por parágrafo/frase e junta os MP3. */
function pedacos(texto: string, limite = 4500): string[] {
  const enc = new TextEncoder();
  const tam = (t: string) => enc.encode(t).length;
  const partes: string[] = [];
  let atual = "";
  const frases = texto.split(/(?<=[.!?…])\s+|\n\s*\n/).map((f) => f.trim()).filter(Boolean);
  for (const f of frases) {
    const junto = atual ? `${atual} ${f}` : f;
    if (tam(junto) <= limite) atual = junto;
    else {
      if (atual) partes.push(atual);
      if (tam(f) <= limite) atual = f;
      else {
        // frase gigante sem pontuação: corta por palavras
        atual = "";
        for (const p of f.split(/\s+/)) {
          const j = atual ? `${atual} ${p}` : p;
          if (tam(j) <= limite) atual = j;
          else { partes.push(atual); atual = p; }
        }
      }
    }
  }
  if (atual) partes.push(atual);
  return partes;
}

async function falarGoogle(voiceId: string, texto: string, ritmo: string) {
  const chave = chaveGoogle();
  if (!/^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9-]+$/.test(voiceId)) throw new Erro("Voz do Google inválida.");
  const idioma = voiceId.split("-").slice(0, 2).join("-");
  const blocos: Uint8Array[] = [];
  for (const pedaco of pedacos(texto)) {
    const pedir = (comRitmo: boolean) =>
      fetch(`${GOOGLE}/text:synthesize?key=${encodeURIComponent(chave)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: { text: pedaco },
          voice: { languageCode: idioma, name: voiceId },
          audioConfig: { audioEncoding: "MP3", ...(comRitmo ? { speakingRate: RITMO_GOOGLE[ritmo] ?? 1 } : {}) },
        }),
      });
    let r = await pedir(true);
    // algumas vozes novas não aceitam mudar a velocidade: tenta de novo sem
    if (r.status === 400) {
      const t = await r.clone().text();
      if (/speaking.?rate/i.test(t)) r = await pedir(false);
    }
    if (!r.ok) await erroGoogle(r);
    const j = await r.json();
    if (!j.audioContent) throw new Erro("O Google não devolveu o áudio.", 502);
    const bin = atob(j.audioContent);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    blocos.push(bytes);
  }
  const total = blocos.reduce((n, b) => n + b.length, 0);
  const tudo = new Uint8Array(total);
  let pos = 0;
  for (const b of blocos) { tudo.set(b, pos); pos += b.length; }
  return tudo;
}

/** Tipo da voz do Google pelo nome (pt-BR-Neural2-A → Neural2). */
function tipoGoogle(nome: string) {
  const t = nome.split("-")[2] ?? "";
  return ({ Standard: "Padrão", Wavenet: "WaveNet", Neural2: "Neural2", Studio: "Studio", Chirp3: "Chirp 3 HD", "Chirp-HD": "Chirp HD", Polyglot: "Polyglot" } as Record<string, string>)[t] ?? t;
}

// ---------------------------------------------------------------- vozes
async function vozesProntas() {
  const vozes: any[] = [];
  const avisos: string[] = [];
  if (env("AZURE_SPEECH_KEY") && env("AZURE_SPEECH_REGION")) {
    try {
      const { chave, base } = azure();
      const r = await fetch(`${base}/voices/list`, { headers: { "Ocp-Apim-Subscription-Key": chave } });
      if (!r.ok) await erroAzure(r);
      const lista = await r.json();
      for (const v of lista as any[]) {
        if (v.Locale !== "pt-BR") continue;
        vozes.push({
          provedor: "azure",
          voice_id: v.ShortName,
          nome: v.DisplayName ?? v.LocalName ?? v.ShortName,
          descricao: ["Grátis (Azure)", v.Gender === "Female" ? "feminina" : v.Gender === "Male" ? "masculina" : null,
            v.StyleList?.length ? `estilos: ${v.StyleList.join(", ")}` : null].filter(Boolean).join(" · "),
          amostra: null,
        });
      }
    } catch (e) {
      avisos.push(e instanceof Erro ? e.message : "Não foi possível listar as vozes da Azure.");
    }
  }
  if (env("GOOGLE_TTS_API_KEY")) {
    try {
      const r = await fetch(`${GOOGLE}/voices?languageCode=pt-BR&key=${encodeURIComponent(chaveGoogle())}`);
      if (!r.ok) await erroGoogle(r);
      const j = await r.json();
      const lista = (j.voices ?? []).filter((v: any) => (v.languageCodes ?? []).includes("pt-BR"));
      lista.sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
      for (const v of lista) {
        vozes.push({
          provedor: "google",
          voice_id: v.name,
          nome: v.name.replace(/^pt-BR-/, ""),
          descricao: ["Grátis (Google)", tipoGoogle(v.name), v.ssmlGender === "FEMALE" ? "feminina" : v.ssmlGender === "MALE" ? "masculina" : null]
            .filter(Boolean).join(" · "),
          amostra: null,
        });
      }
    } catch (e) {
      avisos.push(e instanceof Erro ? e.message : "Não foi possível listar as vozes do Google.");
    }
  }
  if (env("ELEVENLABS_API_KEY")) {
    try {
      const r = await fetch(`${ELEVEN}/voices`, { headers: { "xi-api-key": chaveEleven() } });
      if (!r.ok) await erroEleven(r);
      const j = await r.json();
      for (const v of j.voices ?? []) {
        vozes.push({
          provedor: "elevenlabs",
          voice_id: v.voice_id,
          nome: v.name,
          descricao: ["ElevenLabs", v.labels?.gender, v.labels?.accent, v.labels?.age, v.category].filter(Boolean).join(" · "),
          amostra: v.preview_url ?? null,
        });
      }
    } catch (e) {
      avisos.push(e instanceof Erro ? e.message : "Não foi possível listar as vozes da ElevenLabs.");
    }
  }
  if (vozes.length === 0 && avisos.length === 0) {
    throw new Erro("Nenhum serviço de voz configurado ainda (falta a chave do Google, da Azure ou da ElevenLabs no servidor).", 503);
  }
  return { vozes, avisos };
}

const FRASE_AMOSTRA = "Olá, clientes do Super Mix Braz! Hoje tem oferta especial: picanha a cinquenta e nove e noventa o quilo. Aproveite!";

async function amostra(corpo: any) {
  const provedor: Provedor = ehProvedor(corpo.provedor) ? corpo.provedor : "google";
  const voiceId = String(corpo.voice_id ?? "").trim();
  if (!voiceId) throw new Erro("Escolha a voz.");
  const audio = await falar(provedor, voiceId, FRASE_AMOSTRA, "normal");
  let bin = "";
  for (let i = 0; i < audio.length; i += 0x8000) bin += String.fromCharCode(...audio.subarray(i, i + 0x8000));
  return { audio: `data:audio/mpeg;base64,${btoa(bin)}` };
}

async function adicionarVoz(corpo: any, userId: string) {
  if (!ehProvedor(corpo.provedor)) throw new Erro("Serviço de voz desconhecido.");
  const provedor: Provedor = corpo.provedor;
  const voice_id = String(corpo.voice_id ?? "").trim();
  const nome = String(corpo.nome ?? "").trim();
  if (!voice_id || !nome) throw new Erro("Escolha a voz e dê um nome.");
  const { data, error } = await admin().schema("marketing").from("vozes")
    .upsert({ provedor, voice_id, nome, descricao: corpo.descricao || null, origem: "pronta", ativo: true, criado_por: userId }, { onConflict: "provedor,voice_id" })
    .select().single();
  if (error) throw new Erro("Não foi possível salvar a voz.", 500);
  return { voz: data };
}

const EXT_AUDIO = /\.(mp3|wav|m4a|ogg|webm|aac|flac|mp4)$/i;

async function modelarVoz(form: FormData, userId: string) {
  const nome = String(form.get("nome") ?? "").trim();
  const autorizado = String(form.get("autorizado_por") ?? "").trim();
  const descricao = String(form.get("descricao") ?? "").trim();
  const arquivos = form.getAll("arquivos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!nome) throw new Erro("Dê um nome para a voz.");
  if (!autorizado) throw new Erro("Informe quem é a pessoa dona da voz e que ela autorizou.");
  if (form.get("confirmo") !== "sim") throw new Erro("Confirme que a pessoa autorizou o uso da voz.");
  if (arquivos.length === 0) throw new Erro("Envie pelo menos um áudio.");
  if (arquivos.length > 5) throw new Erro("Envie no máximo 5 áudios.");
  for (const f of arquivos) {
    if (!EXT_AUDIO.test(f.name)) throw new Erro(`"${f.name}" não parece um áudio (use mp3, wav, m4a, ogg ou webm).`);
    if (f.size > 10 * 1024 * 1024) throw new Erro(`"${f.name}" passou de 10 MB.`);
  }

  const envio = new FormData();
  envio.append("name", `Super Mix - ${nome}`);
  envio.append("description", descricao || `Voz modelada no Portal. Dona da voz (autorizou): ${autorizado}`);
  envio.append("remove_background_noise", "true");
  for (const f of arquivos) envio.append("files", f, f.name);
  const r = await fetch(`${ELEVEN}/voices/add`, { method: "POST", headers: { "xi-api-key": chaveEleven() }, body: envio });
  if (!r.ok) await erroEleven(r);
  const j = await r.json();
  if (!j.voice_id) throw new Erro("A ElevenLabs não devolveu a voz criada.", 502);

  // guarda o 1º áudio original como registro (prova da origem da voz)
  const db = admin();
  const id = crypto.randomUUID();
  const ext = arquivos[0].name.match(EXT_AUDIO)?.[1]?.toLowerCase() ?? "mp3";
  const amostra = `amostras/${id}.${ext}`;
  const up = await db.storage.from(BUCKET).upload(amostra, arquivos[0], { contentType: arquivos[0].type || "audio/mpeg" });

  const { data, error } = await db.schema("marketing").from("vozes").insert({
    id,
    nome,
    voice_id: j.voice_id,
    origem: "modelada",
    provedor: "elevenlabs",
    descricao: descricao || null,
    autorizado_por: autorizado,
    amostra_path: up.error ? null : amostra,
    criado_por: userId,
  }).select().single();
  if (error) throw new Erro("A voz foi criada na ElevenLabs, mas não foi salva aqui. Avise o administrador.", 500);
  return { voz: data, precisa_verificar: j.requires_verification === true };
}

async function excluirVoz(corpo: any) {
  const db = admin();
  const { data: voz } = await db.schema("marketing").from("vozes").select("id, voice_id, origem, provedor").eq("id", corpo.id).maybeSingle();
  if (!voz) throw new Erro("Voz não encontrada.", 404);
  // voz modelada é nossa: apaga também na ElevenLabs. Voz pronta só sai da nossa lista.
  if (voz.origem === "modelada" && voz.provedor === "elevenlabs") {
    const r = await fetch(`${ELEVEN}/voices/${encodeURIComponent(voz.voice_id)}`, { method: "DELETE", headers: { "xi-api-key": chaveEleven() } });
    if (!r.ok && r.status !== 404) await erroEleven(r);
  }
  // as locuções antigas continuam com o áudio; a voz só fica inativa
  const { error } = await db.schema("marketing").from("vozes").update({ ativo: false }).eq("id", voz.id);
  if (error) throw new Erro("Não foi possível remover a voz.", 500);
  return { ok: true };
}

// ---------------------------------------------------------------- música de fundo
/** Guarda o MP3 já mixado (voz + trilha) no lugar do áudio só de voz. O de voz fica em voz_path. */
async function salvarMix(form: FormData, userId: string) {
  const id = String(form.get("id") ?? "");
  const trilhaId = String(form.get("trilha_id") ?? "");
  const volume = String(form.get("trilha_volume") ?? "medio");
  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) throw new Erro("O áudio mixado não chegou.");
  if (arquivo.size > 20 * 1024 * 1024) throw new Erro("O áudio mixado passou de 20 MB.");
  if (!["baixo", "medio", "alto"].includes(volume)) throw new Erro("Volume da trilha inválido.");

  const db = admin();
  const { data: loc } = await db.schema("marketing").from("locucoes")
    .select("id, audio_path, voz_path, criado_por").eq("id", id).maybeSingle();
  if (!loc) throw new Erro("Locução não encontrada.", 404);
  if (loc.criado_por !== userId) throw new Erro("Só quem gerou a locução pode juntar a música.", 403);
  const { data: trilha } = await db.schema("marketing").from("trilhas").select("id").eq("id", trilhaId).eq("ativo", true).maybeSingle();
  if (!trilha) throw new Erro("Trilha não encontrada.");

  const voz = loc.voz_path ?? loc.audio_path;
  const caminho = voz.replace(/(-trilha)?\.mp3$/, "") + "-trilha.mp3";
  const up = await db.storage.from(BUCKET).upload(caminho, arquivo, { contentType: "audio/mpeg", upsert: true });
  if (up.error) throw new Erro("Não foi possível guardar o áudio com música. Tente de novo.", 500);
  const { error } = await db.schema("marketing").from("locucoes")
    .update({ audio_path: caminho, voz_path: voz, trilha_id: trilha.id, trilha_volume: volume }).eq("id", loc.id);
  if (error) throw new Erro("Não foi possível salvar a locução com música.", 500);
  const { data: link } = await db.storage.from(BUCKET).createSignedUrl(caminho, 60 * 60);
  return { url: link?.signedUrl ?? null };
}

// ---------------------------------------------------------------- entrada
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData();
      if (form.get("acao") === "salvar_mix") {
        const u = await exigirTela(req, "marketing.locutor");
        return json(await salvarMix(form, u.id));
      }
      if (form.get("acao") !== "modelar_voz") throw new Erro("Ação desconhecida.");
      const u = await exigirTela(req, "marketing.vozes");
      return json(await modelarVoz(form, u.id));
    }
    const corpo = await req.json().catch(() => ({}));
    switch (corpo.acao) {
      case "arrumar":
        await exigirTela(req, "marketing.locutor");
        return json(await arrumar(corpo));
      case "gerar": {
        const u = await exigirTela(req, "marketing.locutor");
        return json(await gerar(corpo, u.id));
      }
      case "vozes_prontas":
        await exigirTela(req, "marketing.vozes");
        return json(await vozesProntas());
      case "amostra":
        await exigirTela(req, "marketing.vozes");
        return json(await amostra(corpo));
      case "adicionar_voz": {
        const u = await exigirTela(req, "marketing.vozes");
        return json(await adicionarVoz(corpo, u.id));
      }
      case "excluir_voz":
        await exigirTela(req, "marketing.vozes");
        return json(await excluirVoz(corpo));
      default:
        throw new Erro("Ação desconhecida.");
    }
  } catch (e) {
    if (e instanceof Erro) return json({ erro: e.message }, e.status);
    console.error(e);
    return json({ erro: "Erro inesperado no servidor. Tente de novo." }, 500);
  }
});

// Mistura VOZ + MÚSICA DE FUNDO no navegador (sem servidor e sem custo) e devolve um MP3.
// Jeito de rádio: a música entra sozinha, abaixa quando o locutor fala, volta no fim e some (fade).
import { Mp3Encoder } from "@breezystack/lamejs";

export type VolumeTrilha = "baixo" | "medio" | "alto";

/** Nível da música sozinha (abertura e final) e embaixo da voz. */
const NIVEL: Record<VolumeTrilha, { cheio: number; fundo: number }> = {
  baixo: { cheio: 0.45, fundo: 0.1 },
  medio: { cheio: 0.6, fundo: 0.16 },
  alto: { cheio: 0.75, fundo: 0.24 },
};

const TAXA = 44100;
const ABERTURA = 2.2; // segundos de música antes da voz
const FINAL = 1.2; // música de volta ao nível cheio depois da voz
const SAIDA = 1.8; // fade final

async function decodificar(dados: ArrayBuffer): Promise<AudioBuffer> {
  const ctx = new AudioContext();
  try {
    return await ctx.decodeAudioData(dados);
  } finally {
    ctx.close();
  }
}

/** Junta voz e trilha. A trilha repete se for mais curta que a locução. */
export async function mixar(voz: ArrayBuffer, trilha: ArrayBuffer, volume: VolumeTrilha): Promise<Blob> {
  const [bVoz, bTrilha] = await Promise.all([decodificar(voz), decodificar(trilha)]);
  const fimVoz = ABERTURA + bVoz.duration;
  const total = fimVoz + FINAL + SAIDA;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * TAXA), TAXA);

  // saída com compressor leve, para não estourar
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -8;
  comp.ratio.value = 4;
  comp.connect(ctx.destination);

  const musica = ctx.createBufferSource();
  musica.buffer = bTrilha;
  musica.loop = true;
  const gMusica = ctx.createGain();
  const { cheio, fundo } = NIVEL[volume];
  const g = gMusica.gain;
  g.setValueAtTime(0, 0);
  g.linearRampToValueAtTime(cheio, 0.4); // entra
  g.setValueAtTime(cheio, ABERTURA - 0.5);
  g.linearRampToValueAtTime(fundo, ABERTURA + 0.1); // abaixa para a voz
  g.setValueAtTime(fundo, fimVoz);
  g.linearRampToValueAtTime(cheio, fimVoz + 0.6); // volta
  g.setValueAtTime(cheio, fimVoz + FINAL);
  g.linearRampToValueAtTime(0, total); // some
  musica.connect(gMusica).connect(comp);
  musica.start(0);

  const fala = ctx.createBufferSource();
  fala.buffer = bVoz;
  const gVoz = ctx.createGain();
  gVoz.gain.value = 1;
  fala.connect(gVoz).connect(comp);
  fala.start(ABERTURA);

  const pronto = await ctx.startRendering();
  return paraMp3(pronto);
}

function paraInt16(canal: Float32Array): Int16Array {
  const out = new Int16Array(canal.length);
  for (let i = 0; i < canal.length; i++) {
    const v = Math.max(-1, Math.min(1, canal[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}

function paraMp3(buf: AudioBuffer): Blob {
  const enc = new Mp3Encoder(2, buf.sampleRate, 160);
  const esq = paraInt16(buf.getChannelData(0));
  const dir = paraInt16(buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0));
  const partes: Uint8Array[] = [];
  const BLOCO = 1152;
  for (let i = 0; i < esq.length; i += BLOCO) {
    const p = enc.encodeBuffer(esq.subarray(i, i + BLOCO), dir.subarray(i, i + BLOCO));
    if (p.length) partes.push(p);
  }
  const fim = enc.flush();
  if (fim.length) partes.push(fim);
  return new Blob(partes as BlobPart[], { type: "audio/mpeg" });
}

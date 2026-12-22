// Navegação simples por endereço (sem biblioteca): "/", "/pop", "/precificacao".
// Dentro de um quadro, o treinamento e o arquivo abertos ficam no endereço (?t=<pasta>&a=<arquivo>),
// para o "voltar" (do Portal e do navegador/celular) subir um nível por vez:
// arquivo → lista do treinamento → cartões → quadros.
// A Vercel já devolve o index.html para qualquer endereço (vercel.json).
import { useEffect, useState } from "react";

const avisar = () => window.dispatchEvent(new PopStateEvent("popstate"));

/** Vai para um endereço (caminho e, se quiser, ?busca). Cada ida vira um passo do "voltar". */
export function irPara(caminho: string, opcoes?: { substituir?: boolean }) {
  const atual = window.location.pathname + window.location.search;
  if (atual === caminho) return;
  if (opcoes?.substituir) window.history.replaceState(null, "", caminho);
  else window.history.pushState(null, "", caminho);
  avisar();
}

/** Monta "/pop?t=...&a=..." sem os valores vazios. */
export function enderecoDoQuadro(codigo: string, pasta?: string, arquivo?: string) {
  const p = new URLSearchParams();
  if (pasta) p.set("t", pasta);
  if (arquivo) p.set("a", arquivo);
  const busca = p.toString();
  return `/${codigo}${busca ? `?${busca}` : ""}`;
}

/** Sobe um nível: arquivo aberto → lista; treinamento → cartões; quadro → início. */
export function voltarUmNivel() {
  const codigo = window.location.pathname.replace(/^\/+|\/+$/g, "");
  const p = new URLSearchParams(window.location.search);
  const pasta = p.get("t") ?? "";
  if (p.get("a")) irPara(enderecoDoQuadro(codigo, pasta));
  else if (pasta) irPara(enderecoDoQuadro(codigo));
  else irPara("/" + codigo.split("/").slice(0, -1).join("/")); // /precificacao/precos → /precificacao → /
}

export function useCaminho() {
  const [caminho, setCaminho] = useState(window.location.pathname);
  useEffect(() => {
    const atualizar = () => setCaminho(window.location.pathname);
    window.addEventListener("popstate", atualizar);
    return () => window.removeEventListener("popstate", atualizar);
  }, []);
  return caminho.replace(/\/+$/, "") || "/";
}

/** Treinamento (t) e arquivo (a) abertos, lidos do endereço. */
export function useBusca() {
  const ler = () => {
    const p = new URLSearchParams(window.location.search);
    return { pasta: p.get("t") ?? "", arquivo: p.get("a") ?? "" };
  };
  const [busca, setBusca] = useState(ler);
  useEffect(() => {
    const atualizar = () => setBusca(ler());
    window.addEventListener("popstate", atualizar);
    return () => window.removeEventListener("popstate", atualizar);
  }, []);
  return busca;
}

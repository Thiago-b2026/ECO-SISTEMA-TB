// Campos por categoria e variações (cadastro único – fase 3).
// O banco (categoria_campos / criar_produto_variacoes / definir_atributos) confere de novo; aqui é só para a tela.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { normalizarNome } from "@/lib/duplicados";

export interface CampoCategoria { nome: string; obrigatorio?: boolean; opcoes?: string[] }
export interface CategoriaCampos { categoria: string; campos: CampoCategoria[]; ativo: boolean }
export type Atributos = Record<string, string>;

/** Categorias principais do Mercado Livre usadas na loja (as de categoria_campos entram também). */
export const CATEGORIAS = [
  "Acessórios para Veículos", "Alimentos e Bebidas", "Arte, Papelaria e Armarinho", "Bebês", "Beleza e Cuidado Pessoal",
  "Brinquedos e Hobbies", "Calçados, Roupas e Bolsas", "Câmeras e Acessórios", "Casa, Móveis e Decoração", "Celulares e Telefones",
  "Construção", "Eletrodomésticos", "Eletrônicos, Áudio e Vídeo", "Esportes e Fitness", "Ferramentas", "Games", "Informática",
  "Joias e Relógios", "Livros, Revistas e Comics", "Pet Shop", "Saúde", "Outros",
];

/** Mesma regra do banco: igual (sem acento/maiúscula) ou o nome curto dentro do nome da categoria ("roupas" → "Calçados, Roupas e Bolsas"). */
export function camposDaCategoria(lista: CategoriaCampos[], categoria: string | null | undefined): CampoCategoria[] {
  const c = normalizarNome(categoria ?? "");
  if (!c) return [];
  const ativos = lista.filter((x) => x.ativo);
  const igual = ativos.find((x) => normalizarNome(x.categoria) === c);
  const dentro = ativos.find((x) => normalizarNome(x.categoria).includes(c));
  return (igual ?? dentro)?.campos ?? [];
}

export function camposFaltando(campos: CampoCategoria[], atr: Atributos): string[] {
  return campos.filter((c) => c.obrigatorio && !(atr[c.nome] ?? "").trim()).map((c) => c.nome);
}

/** "Tênis Puma Smash" + 40 + Preto → "Tênis Puma Smash 40 Preto" (não repete o que já está no nome). */
export function nomeComVariacao(nome: string, campos: CampoCategoria[], atr: Atributos): string {
  const base = nome.trim();
  const extra = campos.map((c) => (atr[c.nome] ?? "").trim())
    .filter((v) => v && !normalizarNome(base).includes(normalizarNome(v)));
  return [base, ...extra].join(" ").trim();
}

export function categoriasParaEscolher(lista: CategoriaCampos[], atual?: string | null): string[] {
  const todas = new Set([...CATEGORIAS, ...lista.filter((x) => x.ativo).map((x) => x.categoria)]);
  if (atual?.trim()) todas.add(atual.trim());
  return [...todas].sort((a, b) => (a === "Outros" ? 1 : b === "Outros" ? -1 : a.localeCompare(b, "pt-BR")));
}

export function useCamposCategoria() {
  const [lista, setLista] = useState<CategoriaCampos[]>([]);
  async function carregar() {
    const { data } = await supabase.from("categoria_campos").select("categoria, campos, ativo").order("categoria");
    setLista(((data ?? []) as CategoriaCampos[]).map((x) => ({ ...x, campos: Array.isArray(x.campos) ? x.campos : [] })));
  }
  useEffect(() => { void carregar(); }, []);
  return { lista, carregar };
}

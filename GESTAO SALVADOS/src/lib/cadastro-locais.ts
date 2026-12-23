// Multiloja: o cadastro aparece em todos os locais; o estoque só muda com entrada ou transferência.
// Produto cadastrado em outro local e ainda sem ficha aqui vem de cadastro_outros_locais com estoque 0.
// A ficha deste local só é criada quando a pessoa abre o produto (garantir_ficha).
import { supabase } from "@/lib/supabase";

export interface EstoqueFora { loja: string; estoque: number }
export interface CadastroDeFora {
  /** id da ficha de OUTRO local: antes de usar aqui, chame garantirFicha */
  id: string; sku: string; titulo: string; codigo_barras: string | null; categoria: string | null; grade: string;
  preco_venda: number; preco_de: number | null; foto_url: string | null; unidade: string; lote_id?: string | null; outros: EstoqueFora[];
}

export async function cadastroDeOutrosLocais(lojaId: string): Promise<CadastroDeFora[]> {
  const { data, error } = await supabase.rpc("cadastro_outros_locais", { _loja_id: lojaId });
  if (error) throw error;
  return (data ?? []) as CadastroDeFora[];
}

export async function garantirFicha(produtoId: string, lojaId: string): Promise<string> {
  const { data, error } = await supabase.rpc("garantir_ficha", { _produto: produtoId, _loja_id: lojaId });
  if (error) throw error;
  return data as string;
}

/** Quem procura um produto quer achar o cadastro mesmo zerado: com busca digitada, o filtro "com estoque" não esconde. */
export function passaEstoque(estoque: number, soComEstoque: boolean, busca: string): boolean {
  return !soComEstoque || estoque > 0 || !!busca.trim();
}

/** "sem estoque aqui · Eldorado 5, Monte Sinai 2" */
export function textoOutros(outros: EstoqueFora[]): string {
  const l = outros.map((o) => `${o.loja} ${Number(o.estoque).toLocaleString("pt-BR", { maximumFractionDigits: 3 })}`);
  return l.length ? `sem estoque aqui · tem em: ${l.join(", ")}` : "sem estoque em nenhum local";
}

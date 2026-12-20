import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase", () => ({ supabase: {} }));
import { buscarItem, fecharPelaPlanilha, type Candidato, type Lote, type TipoBusca } from "@/lib/lotes";
import { ARREDONDAMENTO_PADRAO } from "@/lib/precificacao";

const cand = (id: string, titulo: string, preco: number | null, similaridade: number | null = null): Candidato =>
  ({ id, tipo: "produto", titulo, preco, preco_original: null, foto: "f", link: "l", gtin: null, marca: null, modelo: null, categoria_id: null, similaridade });
const lote = (ordem_busca?: "nome" | "link") => ({ similaridade_min: 70, perc_desconto: 10, perc_custo: 35, rateio: "percentual", ordem_busca }) as Lote;
const item = { termo: "Cafeteira Mondial Dolce Arome", titulo: "Cafeteira Mondial Dolce Arome", codigo_barras: null, valor_planilha: 100, link_planilha: "https://www.mercadolivre.com.br/x/p/MLB1" };
const certo = cand("N", "Cafeteira Mondial Dolce Arome 18 xícaras", 110, 100);

async function rodar(it: typeof item | (Omit<typeof item, "link_planilha"> & { link_planilha: null }), l: Lote, resp: Partial<Record<TipoBusca, Candidato[] | Error>>) {
  const ordem: TipoBusca[] = [];
  const r = await buscarItem(it, l, ARREDONDAMENTO_PADRAO, async (t) => {
    ordem.push(t);
    const x = resp[t] ?? [];
    if (x instanceof Error) throw x;
    return x;
  });
  return { ordem, r };
}

describe("robô: nome ou link primeiro", () => {
  it("nome primeiro: bateu pelo nome, não usa o link", async () => {
    const { ordem, r } = await rodar(item, lote("nome"), { nome: [certo], link: [cand("L", "Outro", 90)] });
    expect(ordem).toEqual(["nome"]);
    expect(r).toMatchObject({ ml_id: "N", status: "sucesso" });
  });
  it("nome primeiro (padrão): não bateu, busca pelo link", async () => {
    const { ordem, r } = await rodar(item, lote(), { nome: [cand("X", "Geladeira Consul", 900, 0)], link: [cand("L", "Cafeteira elétrica preta", 120)] });
    expect(ordem).toEqual(["nome", "link"]);
    expect(r).toMatchObject({ ml_id: "L", status: "sucesso", similaridade: 100 });
  });
  it("link primeiro: anúncio exato resolve sem buscar o nome; se o link falhar, usa o nome", async () => {
    const a = await rodar(item, lote("link"), { link: [cand("L", "Cafeteira elétrica preta", 120)] });
    expect(a.ordem).toEqual(["link"]);
    const b = await rodar(item, lote("link"), { link: new Error("negado"), nome: [certo] });
    expect(b.ordem).toEqual(["link", "nome"]);
    expect(b.r).toMatchObject({ ml_id: "N", status: "sucesso" });
  });
  it("parecido pelo nome do link não passa como exato, e sem preço fica para conferir", async () => {
    const a = await rodar(item, lote("link"), { link: [cand("P", "Geladeira Consul", 900, 90)] });
    expect(a.r).toMatchObject({ status: "nao_encontrado", ml_id: null });
    const b = await rodar(item, lote("link"), { link: [cand("L", "Cafeteira", null)] });
    expect(b.r).toMatchObject({ ml_id: "L", status: "sucesso", preco_venda: 100 }); // produto exato do link + preço da planilha
  });
  it("sem preço no ML: usa o valor da planilha, sem desconto; com preço no ML, vale o ML", async () => {
    const a = await rodar(item, lote("link"), { link: [cand("L", "Cafeteira", null)] });
    expect(a.r).toMatchObject({ preco_ml: null, preco_venda: 100, custo_unit: 35, status: "sucesso" });
    const b = await rodar({ ...item, valor_planilha: 0 }, lote("link"), { link: [cand("L", "Cafeteira", null)] });
    expect(b.r.preco_venda).toBeNull();
    const c = await rodar({ ...item, link_planilha: null }, lote(), { nome: [cand("N", certo.titulo, null)] });
    expect(c.r.preco_venda).toBeNull();
    const d = await rodar(item, lote(), { nome: [certo] });
    expect(d.r.preco_venda).not.toBe(100);
  });
  it("consulta oficial: link primeiro, não insiste por falta de preço, e parecido pelo nome fica para conferir", async () => {
    const roda = async (resp: Partial<Record<TipoBusca, Candidato[]>>) => {
      const ordem: TipoBusca[] = [];
      const r = await buscarItem(item, lote("nome"), ARREDONDAMENTO_PADRAO, async (t) => { ordem.push(t); return resp[t] ?? []; }, true);
      return { ordem, r };
    };
    const exato = await roda({ link: [cand("L", "Cafeteira elétrica preta", null)] });
    expect(exato.ordem).toEqual(["link"]);
    expect(exato.r).toMatchObject({ ml_id: "L", status: "sucesso", preco_venda: 100, custo_unit: 35 });
    expect(exato.r.categoria).toBeUndefined(); // não apaga a categoria da planilha
    const parecido = await roda({ link: [cand("P", "Cafeteira Mondial Dolce Arome 18 xícaras", null, 90)] });
    expect(parecido.ordem).toEqual(["link"]);
    expect(parecido.r).toMatchObject({ ml_id: "P", status: "similar", preco_venda: 100 });
    const fraco = await roda({ link: [cand("X", "Geladeira Consul", null, 90)] });
    expect(fraco.ordem).toEqual(["link", "nome"]);
    expect(fraco.r).toMatchObject({ status: "nao_encontrado", ml_id: null });
  });
  it("fechar pela planilha: nome e preço da planilha; foto só do bem parecido; sucesso não muda", () => {
    expect(fecharPelaPlanilha(item, { status: "similar", similaridade: 90 })).toEqual({ status: "sucesso", titulo: item.termo, preco_venda: 100 });
    expect(fecharPelaPlanilha(item, { status: "similar", similaridade: 60 })).toMatchObject({ status: "sucesso", foto_url: null, ml_id: null, preco_venda: 100 });
    expect(fecharPelaPlanilha(item, { status: "nao_encontrado", similaridade: 30 })).toMatchObject({ status: "sucesso", foto_url: null });
    expect(fecharPelaPlanilha(item, { status: "sucesso", similaridade: 100 })).toBeNull();
    expect(fecharPelaPlanilha({ ...item, valor_planilha: null }, { status: "similar", similaridade: 90 })).toBeNull();
  });
  it("sem link na planilha: igual a antes (só nome), e erro sobe", async () => {
    const semLink = { ...item, link_planilha: null };
    expect((await rodar(semLink, lote("link"), { nome: [certo] })).ordem).toEqual(["nome"]);
    await expect(rodar(semLink, lote(), { nome: new Error("fora do ar") })).rejects.toThrow("fora do ar");
  });
});

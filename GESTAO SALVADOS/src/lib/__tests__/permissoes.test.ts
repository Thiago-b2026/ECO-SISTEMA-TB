import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { horaNoFuturo } from "@/lib/sale-datetime";
import { ACOES_ESPECIAIS, ACOES_RESTRITAS, MODELOS, MODULOS } from "@/lib/permissoes";

describe("modelos de permissão", () => {
  it("cobrem todas as áreas e ações, sem inserir/editar/excluir sem ver", () => {
    for (const md of MODELOS) {
      expect(Object.keys(md.modulos).sort()).toEqual(MODULOS.map((m) => m.id).sort());
      expect(Object.keys(md.acoes).sort()).toEqual(ACOES_ESPECIAIS.map((a) => a.id).sort());
      for (const l of Object.values(md.modulos)) if (l.inserir || l.editar || l.excluir) expect(l.ver).toBe(true);
    }
  });
  it("vendedor vende mas não cancela nem dá desconto", () => {
    const v = MODELOS.find((m) => m.id === "vendedor")!;
    expect(v.modulos.vendas.inserir).toBe(true);
    expect(v.modulos.produtos.ver).toBe(true);
    expect(v.acoes["vendas.cancelar"]).toBe(false);
    expect(v.acoes["vendas.desconto"]).toBe(false);
  });
});

describe("ações especiais novas (13/12): aparecem no editor e começam desligadas", () => {
  const novas = ["vendas.autorizar_desconto", "vendas.editar"] as const;
  it("estão no editor de permissões e são restritas (só liga quando o admin marcar)", () => {
    for (const c of novas) {
      expect(ACOES_ESPECIAIS.some((a) => a.id === c), c).toBe(true);
      expect(ACOES_RESTRITAS, c).toContain(c);
      for (const md of MODELOS.filter((m) => m.id !== "admin")) expect(md.acoes[c], `${md.id}: ${c}`).toBe(false);
    }
  });
  it("o banco aceita gravar a permissão (constraint) e confere de novo na função", () => {
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000048_editar_venda.sql"), "utf8");
    for (const c of novas) expect(sql, c).toContain(`'${c}'`);
    expect(sql).toContain("a.chave = 'vendas.editar' and a.permitido");
    const sql45 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000045_autorizacao_desconto.sql"), "utf8");
    expect(sql45).toContain("a.chave = 'vendas.autorizar_desconto' and a.permitido");
    // pedido de alteração de venda: só quem tem "vendas.editar" (ou admin) responde
    const sql49 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000049_pedido_edicao_venda.sql"), "utf8");
    expect(sql49).toMatch(/responder_edicao_venda[\s\S]*pode_editar_venda\(auth\.uid\(\)\)/);
    expect(sql49).toContain("Ninguém autoriza o próprio pedido");
  });
});

describe("produtividade do cadastro", () => {
  it("flag nova no editor, restrita, e o banco confere", async () => {
    expect(ACOES_ESPECIAIS.some((a) => a.id === "produtos.produtividade")).toBe(true);
    expect(ACOES_RESTRITAS).toContain("produtos.produtividade");
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261214000050_produtividade_cadastro.sql"), "utf8");
    expect(sql).toContain("'produtos.produtividade'");
    expect(sql).toContain("public.pode_ver_produtividade(auth.uid()) or b.uid = auth.uid()");
  });
  it("soma por usuário e por forma", async () => {
    const { resumoPorUsuario } = await import("@/components/produtividade-cadastro");
    const r = resumoPorUsuario([
      { dia: "2026-12-14", user_id: "a", usuario: "ANA", forma: "Produto avulso", produtos: 3, unidades: 10 },
      { dia: "2026-12-13", user_id: "a", usuario: "ANA", forma: "Lote · busca ML", produtos: 5, unidades: 7 },
      { dia: "2026-12-14", user_id: "b", usuario: "BIA", forma: "Produto avulso", produtos: 1, unidades: 1 },
    ]);
    expect(r[0]).toMatchObject({ usuario: "ANA", produtos: 8, unidades: 17, porForma: { "Produto avulso": 3, "Lote · busca ML": 5 } });
    expect(r[1].usuario).toBe("BIA");
  });
});

describe("hora da venda na Frente de Caixa", () => {
  it("flag no editor, restrita, e o banco confere (só hoje, nunca no futuro)", () => {
    expect(ACOES_ESPECIAIS.some((a) => a.id === "vendas.editar_hora")).toBe(true);
    expect(ACOES_RESTRITAS).toContain("vendas.editar_hora");
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261219000063_hora_venda_pdv.sql"), "utf8");
    expect(sql).toContain("a.chave = 'vendas.editar_hora' and a.permitido");
    expect(sql).toContain("if not public.pode_editar_hora_venda() then raise exception");
    expect(sql).toContain("if _data > now() then raise exception");
  });
  it("sabe quando a hora ainda não chegou, no fuso de São Paulo", () => {
    const agora = new Date("2026-12-19T18:30:00Z"); // 15:30 em São Paulo
    expect(horaNoFuturo("15:30", agora)).toBe(false);
    expect(horaNoFuturo("09:10", agora)).toBe(false);
    expect(horaNoFuturo("15:31", agora)).toBe(true);
    expect(horaNoFuturo("00:10", new Date("2026-12-20T02:50:00Z"))).toBe(false); // 23:50 do dia 19
  });
});

describe("inativar produto e balanço", () => {
  it("flag no editor, restrita, e o banco recusa inativar com estoque", () => {
    expect(ACOES_ESPECIAIS.some((a) => a.id === "produtos.inativar")).toBe(true);
    expect(ACOES_RESTRITAS).toContain("produtos.inativar");
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000065_inativar_produto_balanco.sql"), "utf8");
    // a lista de ações permitidas no banco fica na migration mais nova que a recria
    const lista = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000069_enviar_deposito.sql"), "utf8");
    for (const a of ACOES_ESPECIAIS) expect(lista).toContain(`'${a.id}'`);
    expect(sql).toContain("if new.estoque_atual <> 0 then");
    expect(sql).toContain("not public.pode_inativar_produto()");
  });
});

describe("baixa de preço no cadastro único", () => {
  it("flag restrita no editor e o banco: maior sobe, menor vira pedido", () => {
    expect(ACOES_ESPECIAIS.some((a) => a.id === "produtos.autorizar_preco")).toBe(true);
    expect(ACOES_RESTRITAS).toContain("produtos.autorizar_preco");
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000068_preco_cadastro_unico.sql"), "utf8");
    expect(sql).toContain("if _preco > _atual.preco_venda then");
    expect(sql).toContain("if not (public.pode_autorizar_preco() and public.pode_ver_loja(pp.loja_id)) then");
  });
});

describe("enviar do Depósito", () => {
  it("flag restrita e o banco confere ao transferir e ao responder pedido do Depósito", () => {
    expect(ACOES_ESPECIAIS.some((a) => a.id === "produtos.enviar_deposito")).toBe(true);
    expect(ACOES_RESTRITAS).toContain("produtos.enviar_deposito");
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000069_enviar_deposito.sql"), "utf8");
    expect(sql.match(/and deposito\) and not public\.pode_enviar_deposito\(\)/g)?.length).toBe(2);
    expect(sql).toContain("and (not lo.deposito or public.pode_enviar_deposito())");
  });
});

describe("parecidos no pedido e no envio", () => {
  it("ligar ao cadastro da loja exige poder enviar daquele local; a parte interna não fica aberta", () => {
    const sql = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000070_parecidos_pedido_envio.sql"), "utf8");
    expect(sql).toContain("revoke all on function public.vincular_catalogo_interno(uuid, uuid) from public, anon, authenticated");
    expect(sql).toMatch(/ligar_para_transferir[\s\S]*pode_ver_tela\('pdv\.transferencias'\)[\s\S]*pode_enviar_deposito\(\)/);
    expect(sql).toMatch(/function public\.vincular_catalogo\(_produto uuid, _ao uuid\)[\s\S]*pode_inativar_produto\(\)/);
  });
});

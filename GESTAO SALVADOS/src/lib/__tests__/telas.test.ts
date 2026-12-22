import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MODELOS, MODULOS, type Modulo } from "@/lib/permissoes";
import { NAV, itemDaRota } from "@/lib/nav";
import {
  GRUPOS, SISTEMAS, SISTEMAS_EDITAVEIS, TELAS, TELAS_EDITAVEIS, estadoGrupo, estadoSistema, mapaDeLinhas,
  podeVerTela, sistemasDoUsuario, telaDaRota, telasLegado, telasVazias,
} from "@/lib/telas";

const SQL17 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261108000017_permissao_por_tela.sql"), "utf8");
const SQL18 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261108000018_portal_redes_unidades.sql"), "utf8");
// migrations posteriores que incluem sistemas/telas novos (ex.: Check List, 0023)
const SQL23 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261110000023_checklist_telas.sql"), "utf8");
const SQL24 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261110000024_checklist_empresas.sql"), "utf8");
const SQL25 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261111000025_checklist_tempos_tela.sql"), "utf8");
// quadros POP e Precificação dentro do Portal (0026)
const SQL26 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261113000026_portal_quadros_pop_precificacao.sql"), "utf8");
// Meta de Vendas e Premiação (0027)
const SQL27 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261115000027_metas_telas.sql"), "utf8");
// nomes novos dos grupos do PDV: Cadastro de produtos e Cadastro de usuários (0036)
const SQL36 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261202000036_grupos_cadastro_produtos_usuarios.sql"), "utf8");
// tela nova "Cadastro de usuário" (pdv.usuarios) separada de "Cadastro de pessoas" (0037)
const SQL37 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261202000037_tela_cadastro_usuario.sql"), "utf8");
// Cadastro numa tela só: nomes das telas pdv.pessoas e pdv.usuarios (0038)
const SQL38 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261202000038_cadastro_unico_retroativa_meses.sql"), "utf8");
// grupo "Cadastro" do editor de permissões com 4 flags (0039)
const SQL39 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261202000039_permissoes_grupo_cadastro.sql"), "utf8");
// tela nova "Estoque" (aba ESTOQUE em Produtos) (0044)
const SQL44 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261213000044_tela_estoque.sql"), "utf8");
// tela nova "Auditoria e produtividade" (0059)
const SQL59 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261217000059_tela_auditoria_produtividade.sql"), "utf8");
// quadro Marketing (Locutor de Supermercado) dentro do Portal (0072)
const SQL72 = readFileSync(resolve(process.cwd(), "supabase/migrations/20261220000072_marketing_telas.sql"), "utf8");
const SQL = `${SQL17}\n${SQL18}\n${SQL23}\n${SQL24}\n${SQL25}\n${SQL26}\n${SQL27}\n${SQL36}\n${SQL37}\n${SQL38}\n${SQL39}\n${SQL44}\n${SQL59}\n${SQL72}`;
const CONF18 = readFileSync(resolve(process.cwd(), "supabase/scripts/conferir_portal_antes.sql"), "utf8");
const CONFERIR = readFileSync(resolve(process.cwd(), "supabase/scripts/conferir_telas_antes.sql"), "utf8");
const CATALOGO = JSON.parse(readFileSync(resolve(process.cwd(), "../MEU SUPERVISOR/sistemas.json"), "utf8")) as { sistemas: { codigo?: string; nome: string }[] };
const tudoVe = () => true;
const nada = new Set<string>();

describe("regra de tela", () => {
  it("é BLOQUEADA por padrão (sem flag = não vê)", () => {
    for (const t of TELAS_EDITAVEIS) expect(podeVerTela(t.codigo, { admin: false, liberadas: nada })).toBe(false);
    expect(Object.values(telasVazias()).every((v) => v === false)).toBe(true);
    expect(mapaDeLinhas([])["pdv.etiquetas"]).toBe(false);
  });

  it("admin vê tudo, inclusive as telas exclusivas do Admin", () => {
    for (const t of TELAS) expect(podeVerTela(t.codigo, { admin: true, liberadas: nada })).toBe(true);
  });

  it("libera só a tela marcada (Etiquetas sem Mercadológico e sem Transferências)", () => {
    const liberadas = new Set(["pdv.etiquetas"]);
    expect(podeVerTela("pdv.etiquetas", { admin: false, liberadas })).toBe(true);
    expect(podeVerTela("pdv.mercadologico", { admin: false, liberadas })).toBe(false);
    expect(podeVerTela("pdv.transferencias", { admin: false, liberadas })).toBe(false);
  });

  it("Login de acesso, Usuários do RH e o Portal são só do Admin (sem checkbox); Cadastro e Cadastro de empresa são liberáveis", () => {
    const so = ["pdv.login_acesso", "rh.usuarios", "portal.usuarios", "portal.redes", "portal.permissoes", "checklist.empresas", "metas.empresas", "metas.usuarios"];
    const liberadas = new Set([...so, "pdv.pessoas"]);
    for (const c of so) {
      expect(podeVerTela(c, { admin: false, liberadas })).toBe(false);
      expect(TELAS_EDITAVEIS.map((t) => t.codigo)).not.toContain(c);
    }
    expect(podeVerTela("pdv.pessoas", { admin: false, liberadas })).toBe(true);
    expect(TELAS_EDITAVEIS.map((t) => t.codigo)).toContain("pdv.lojas");
    expect(TELAS.filter((t) => t.somenteAdmin).map((t) => t.codigo).sort()).toEqual([...so].sort());
  });

  it("tela sem controle (Minha conta) continua liberada", () => {
    expect(podeVerTela("pdv.conta_inexistente", { admin: false, liberadas: nada })).toBe(true);
  });
});

describe("3 níveis: sistema → grupo → tela", () => {
  it("estado do SISTEMA e do GRUPO: nenhum, parcial e todos", () => {
    const m = telasVazias();
    expect(estadoSistema(m, "pdv")).toBe("nenhum");
    expect(estadoGrupo(m, "pdv", "produtos")).toBe("nenhum");
    m["pdv.etiquetas"] = true;
    expect(estadoGrupo(m, "pdv", "produtos")).toBe("parcial");
    expect(estadoSistema(m, "pdv")).toBe("parcial");
    expect(estadoSistema(m, "rh")).toBe("nenhum");
    for (const t of TELAS_EDITAVEIS) if (t.grupo === "produtos") m[t.codigo] = true;
    expect(estadoGrupo(m, "pdv", "produtos")).toBe("todos");
    for (const t of TELAS_EDITAVEIS) if (t.sistema === "rh") m[t.codigo] = true;
    expect(estadoSistema(m, "rh")).toBe("todos");
  });

  it("grupos do PDV = organização nova do menu, e do RH como combinado", () => {
    expect(GRUPOS.filter((g) => g.sistema === "pdv").map((g) => g.nome)).toEqual(["Dashboard", "PDV · Frente de loja", "Produtos e estoque", "Cadastro", "Financeiro", "CRM e WhatsApp"]);
    const pdv = (g: string) => TELAS.filter((t) => t.sistema === "pdv" && t.grupo === g).map((t) => t.codigo);
    expect(pdv("dashboard")).toEqual(["pdv.dashboard", "pdv.relatorios", "pdv.auditoria"]);
    expect(pdv("frente")).toEqual(["pdv.pdv", "pdv.vendas"]);
    expect(pdv("produtos")).toEqual(["pdv.estoque", "pdv.mercadologico", "pdv.lotes", "pdv.etiquetas", "pdv.transferencias", "pdv.mercado_livre"]);
    expect(pdv("financeiro")).toEqual(["pdv.financeiro", "pdv.caixa", "pdv.pagamentos", "pdv.contas_bancarias", "pdv.plano_contas"]);
    // editor de permissões: grupo "Cadastro" com 4 flags (+ Login de acesso, só do admin)
    expect(pdv("cadastros")).toEqual(["pdv.pessoas", "pdv.usuarios", "pdv.produtos", "pdv.lojas", "pdv.login_acesso"]);
    expect(pdv("crm")).toEqual(["pdv.crm"]);
    const rh = (g: string) => TELAS.filter((t) => t.sistema === "rh" && t.grupo === g && !t.somenteAdmin).map((t) => t.codigo);
    expect(rh("lancamentos")).toEqual(["rh.painel", "rh.historico"]);
    expect(rh("consolidado")).toEqual(["rh.global", "rh.empresas"]);
  });

  it("todo código de tela é <sistema>.<tela> e aponta para sistema e grupo existentes", () => {
    for (const t of TELAS) {
      expect(t.codigo.startsWith(t.sistema + "."), t.codigo).toBe(true);
      expect(GRUPOS.some((g) => g.sistema === t.sistema && g.codigo === t.grupo), t.codigo).toBe(true);
    }
  });

  it("editor mostra só sistemas ativos com tela (PDV, RH, Check List, Meta de Vendas, POP e Precificação; o Portal fica de fora até a fase 2)", () => {
    expect(SISTEMAS_EDITAVEIS.map((s) => s.codigo)).toEqual(["pdv", "rh", "checklist", "metas", "pop", "marketing", "precificacao"]);
  });

  it("menu Sistemas: só os sistemas em que ele tem pelo menos uma tela", () => {
    expect(sistemasDoUsuario({ admin: false, liberadas: new Set(["pdv.pdv"]) }).map((s) => s.codigo)).toEqual(["pdv"]);
    expect(sistemasDoUsuario({ admin: false, liberadas: new Set(["rh.global"]) }).map((s) => s.codigo)).toEqual(["rh"]);
    expect(sistemasDoUsuario({ admin: false, liberadas: nada })).toEqual([]);
    expect(sistemasDoUsuario({ admin: true, liberadas: nada }).map((s) => s.codigo)).toEqual(["pdv", "rh", "checklist", "metas", "pop", "marketing", "precificacao"]);
    expect(sistemasDoUsuario({ admin: false, liberadas: new Set(["metas.meu_desempenho"]) }).map((s) => s.codigo)).toEqual(["metas"]);
    expect(sistemasDoUsuario({ admin: false, liberadas: new Set(["precificacao.resultados"]) }).map((s) => s.codigo)).toEqual(["precificacao"]);
    expect(sistemasDoUsuario({ admin: false, liberadas: new Set(["checklist.hoje"]) }).map((s) => s.codigo)).toEqual(["checklist"]);
  });
});

describe("migração dos usuários atuais (ninguém perde acesso)", () => {
  const menuAntigo = (role: "gerente" | "vendedor" | "estoquista", ver: (m: Modulo) => boolean) =>
    new Set(NAV.filter((n) => n.tela && n.roles.includes(role) && (!n.modulo || ver(n.modulo))).map((n) => n.tela!));

  for (const role of ["gerente", "vendedor", "estoquista"] as const) {
    it(`${role}: as telas migradas são exatamente as que ele via no menu`, () => {
      const migradas = [...telasLegado(role, tudoVe)].filter((c) => c.startsWith("pdv.")).sort();
      expect(migradas).toEqual([...menuAntigo(role, tudoVe)].sort());
    });
  }

  it("respeita área sem 'ver' (vendedor sem CRM não ganha a tela de CRM)", () => {
    const s = telasLegado("vendedor", (m) => m !== "crm");
    expect(s.has("pdv.crm")).toBe(false);
    expect(s.has("pdv.pdv")).toBe(true);
  });

  it("vendedor não ganha Etiquetas nem Financeiro; estoquista não ganha PDV", () => {
    const v = telasLegado("vendedor", tudoVe);
    expect(v.has("pdv.etiquetas")).toBe(false);
    expect(v.has("pdv.financeiro")).toBe(false);
    expect(telasLegado("estoquista", tudoVe).has("pdv.pdv")).toBe(false);
  });

  it("RH: membro ganha Painel/Histórico/Visão Global/Empresas; Usuários do RH nunca (só Admin)", () => {
    const membro = telasLegado("vendedor", tudoVe, { membro: true });
    expect(["rh.painel", "rh.historico", "rh.global", "rh.empresas"].every((c) => membro.has(c))).toBe(true);
    expect(membro.has("rh.usuarios")).toBe(false);
    expect([...telasLegado("gerente", tudoVe)].some((c) => c.startsWith("rh."))).toBe(false);
  });

  it("o SQL da migration e a conferência usam os mesmos perfis e áreas do front", () => {
    for (const t of TELAS.filter((x) => x.sistema === "pdv" && !x.somenteAdmin)) {
      // linha da regra de acesso: ('código', array[perfis], 'área' | null) — a última migration que fala da tela vale
      const linha = SQL.split("\n").filter((l) => l.includes(`('${t.codigo}',`) && /array\[[^\]]*\],\s+('[a-z_]+'|null)\)/.test(l)).at(-1);
      expect(linha, t.codigo).toBeTruthy();
      for (const p of t.perfis) expect(linha).toContain(`'${p}'`);
      expect(linha).toContain(t.area ? `'${t.area}')` : "null)");
      const conf = CONFERIR.split("\n").find((l) => l.includes(`('${t.codigo}',`));
      expect(conf, `conferência: ${t.codigo}`).toBeTruthy();
      for (const p of t.perfis) expect(conf).toContain(`'${p}'`);
    }
  });
});

describe("catálogo", () => {
  it("toda tela do front existe nas migrations e vice-versa, com sistema, grupo (após o regrupamento) e somente_admin iguais", () => {
    // cada tela pelo último insert que fala dela (ex.: Cadastro de empresa deixou de ser só do admin na 0039)
    const doSql = [...new Map([...SQL.matchAll(/^\s+\('([a-z_]+\.[a-z_]+)',\s+'[^']+',\s+'([a-z]+)',\s+'([a-z]+)',\s+'[^']+',\s+\d+,\s+(true|false)\)/gm)].map((m) => [m[1], m])).values()];
    expect(doSql.map((m) => m[1]).sort()).toEqual(TELAS.map((t) => t.codigo).sort());
    const corte = (sql: string) => sql.slice(sql.indexOf("-- REGRUPAMENTO_PDV"), sql.indexOf("-- FIM_REGRUPAMENTO_PDV"));
    const bloco = `${corte(SQL18)}\n${corte(SQL37)}\n${corte(SQL38)}\n${corte(SQL39)}\n${corte(SQL44)}\n${corte(SQL59)}`;
    const novoGrupo = new Map([...bloco.matchAll(/\('(pdv\.[a-z_]+)',\s+'([a-z]+)',\s+'([^']+)',\s+\d+\)/g)].map((m) => [m[1], { grupo: m[2], nome: m[3] }]));
    expect([...novoGrupo.keys()].sort()).toEqual(TELAS.filter((t) => t.sistema === "pdv").map((t) => t.codigo).sort());
    for (const m of doSql) {
      const t = TELAS.find((x) => x.codigo === m[1])!;
      const grupo = novoGrupo.get(t.codigo)?.grupo ?? m[3];
      expect([m[2], grupo, m[4] === "true"], t.codigo).toEqual([t.sistema, t.grupo, !!t.somenteAdmin]);
      if (novoGrupo.has(t.codigo)) expect(novoGrupo.get(t.codigo)!.nome, t.codigo).toBe(t.nome);
    }
  });

  it("a conferência da fase 1 usa exatamente as mesmas regras de conversão da migration", () => {
    const semCR = (t: string) => t.split(String.fromCharCode(13)).join("");
    const pega = (bruto: string) => { const txt = semCR(bruto); return txt.slice(txt.indexOf("('pdv.pdv',              'ver'"), txt.indexOf("('pdv.crm',              'exportar'")); };
    expect(pega(CONF18).length).toBeGreaterThan(100);
    expect(pega(CONF18)).toBe(pega(SQL18));
  });

  it("toda tela/ação usada na conversão existe no catálogo de ações da tela (tela_acoes)", () => {
    const bloco = (sql: string) => sql.slice(sql.indexOf("insert into public.tela_acoes"), sql.indexOf(") as x(t, a)"));
    const ta = `${bloco(SQL18)}
${bloco(SQL23)}
${bloco(SQL24)}
${bloco(SQL25)}
${bloco(SQL26)}
${bloco(SQL27)}
${bloco(SQL37)}
${bloco(SQL44)}
${bloco(SQL59)}
${bloco(SQL72)}`;
    const mapa = new Map([...ta.matchAll(/\('([a-z_]+\.[a-z_]+)',\s+array\[([^\]]+)\]\)/g)].map((m) => [m[1], m[2].replace(/'/g, "").split(",")]));
    expect([...mapa.keys()].sort()).toEqual(TELAS.map((t) => t.codigo).sort());
    for (const m of SQL18.matchAll(/\('((?:pdv|rh)\.[a-z_]+)',\s+'([a-z_]+)',\s+(?:array|true|false)/g)) {
      expect(mapa.get(m[1]), `${m[1]} / ${m[2]}`).toContain(m[2]);
    }
  });

  it("sistemas e grupos do front existem na migration", () => {
    for (const s of SISTEMAS) expect(SQL, s.codigo).toMatch(new RegExp(`\\('${s.codigo}',\\s+'${s.nome}'`));
    for (const g of GRUPOS) expect(SQL, g.codigo).toMatch(new RegExp(`\\('${g.sistema}',\\s+'${g.codigo}',\\s+'${g.nome}'`));
  });

  it("MEU SUPERVISOR/sistemas.json tem o mesmo código de cada sistema", () => {
    const codigos = CATALOGO.sistemas.map((s) => s.codigo).sort();
    expect(codigos).toEqual(SISTEMAS.map((s) => s.codigo).sort());
    for (const s of SISTEMAS) expect(CATALOGO.sistemas.find((x) => x.codigo === s.codigo)?.nome).toBe(s.nome);
  });

  it("todo item do menu (menos Minha conta) tem tela do PDV com a mesma rota", () => {
    for (const n of NAV) {
      if (n.to === "/conta") continue;
      expect(n.tela, n.to).toBeTruthy();
      expect(TELAS.find((t) => t.codigo === n.tela)?.rota, n.to).toBe(n.to);
      expect(n.tela!.startsWith("pdv."), n.to).toBe(true);
    }
  });

  it("rota filha usa a tela do pai", () => {
    expect(itemDaRota("/lotes/123")?.tela).toBe("pdv.lotes");
    expect(telaDaRota("/lotes/123")?.codigo).toBe("pdv.lotes");
    expect(telaDaRota("/historico", "rh")?.codigo).toBe("rh.historico");
    expect(telaDaRota("/", "rh")?.codigo).toBe("rh.painel");
  });

  it("modelos prontos cobrem todas as telas editáveis", () => {
    for (const md of MODELOS) expect(Object.keys(md.telas).sort()).toEqual(TELAS_EDITAVEIS.map((t) => t.codigo).sort());
    const v = MODELOS.find((m) => m.id === "vendedor")!;
    expect(v.telas["pdv.pdv"]).toBe(true);
    expect(v.telas["pdv.financeiro"]).toBe(false);
    expect(MODELOS.find((m) => m.id === "tudo")!.telas["rh.global"]).toBe(true);
    expect(MODELOS.find((m) => m.id === "gerente")!.telas["rh.global"]).toBe(false);
  });

  it("toda área usada por uma tela existe", () => {
    const areas = MODULOS.map((m) => m.id);
    for (const t of TELAS) if (t.area) expect(areas).toContain(t.area);
  });
});

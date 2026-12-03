import { describe, expect, it } from "vitest";
import { rotulo } from "@/components/auditoria-relatorio";

describe("auditoria: nome do registro", () => {
  it("venda mostra sempre o número, nunca nome de produto ou id", () => {
    expect(rotulo({ tabela: "vendas", registro_id: "v1", antes: null, depois: { numero: 10591, total: 25.5 } })).toBe("nº 10591");
    // cancelamento: a auditoria guarda só os campos que mudaram → número vem do cadastro
    const nomes = new Map([["vendas:v2", "10002"], ["produtos:p1", "AREIA PET"]]);
    expect(rotulo({ tabela: "vendas", registro_id: "v2", antes: { status: "finalizada" }, depois: { status: "cancelada" } }, nomes)).toBe("nº 10002");
    expect(rotulo({ tabela: "vendas", registro_id: "v3", antes: null, depois: { status: "cancelada" } }, nomes)).toBe("(venda apagada)");
    expect(rotulo({ tabela: "vendas", registro_id: null, antes: null, depois: { status: "cancelada" } }, nomes)).toBe("(não identificado)");
    expect(rotulo({ tabela: "produtos", registro_id: null, antes: { preco_de: 1 }, depois: { preco_de: 2 } }, nomes)).toBe("(não identificado)");
  });

  it("produto alterado mostra o nome do produto, não o id", () => {
    const nomes = new Map([["produtos:p1", "AREIA PET"]]);
    expect(rotulo({ tabela: "produtos", registro_id: "p1", antes: { preco_de: 10 }, depois: { preco_de: 12 } }, nomes)).toBe("AREIA PET");
    expect(rotulo({ tabela: "produtos", registro_id: "p1", antes: null, depois: { titulo: "AREIA PET 4KG" } }, nomes)).toBe("AREIA PET 4KG");
  });
});

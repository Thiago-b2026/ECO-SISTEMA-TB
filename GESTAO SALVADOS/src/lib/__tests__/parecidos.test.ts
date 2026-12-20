import { describe, expect, it } from "vitest";
import { acharParecidos, anuncioML, compararProdutos, indiceParecidos, palavrasChave, paresRepetidos } from "@/lib/duplicados";

describe("produto parecido escrito diferente", () => {
  it("plural, unidade separada e palavras vazias não atrapalham", () => {
    expect([...palavrasChave("Shampoo para Cavalos Good Horse 700 ML")]).toEqual(["shampoo", "cavalo", "good", "horse", "700ml"]);
  });
  it("casos reais da Monte Sinai", () => {
    expect(compararProdutos({ titulo: "Shampoo para Cavalo Good Horse 700 ML" }, { titulo: "Shampoo para Cavalos Good Horse Vitamina A 700ml" })).toMatchObject({ forte: false });
    expect(compararProdutos({ titulo: "Garrafa térmica Termolar Lúmina 1.8 L" }, { titulo: "Garrafa Térmica Lúmina Inox 1,8l Termolar" })).toMatchObject({ motivo: "nome" });
    expect(compararProdutos({ titulo: "Multiprocessador Turbo Chef 9 em 1 Mondial 1000W MPN-01-BF" }, { titulo: "Multiprocessador Turbo Chef 9 Em 1 Mondial 1000w Mpn-01-bf Preto 127v" })).toMatchObject({ forte: true, motivo: "modelo" });
    expect(compararProdutos({ titulo: "Jaleco Feminino Acinturado Manga Longa Zíper Oxford" }, { titulo: "Jaleco Feminino Manga Longa Zíper Oxford Acinturado" })).toMatchObject({ forte: true, motivo: "palavras" });
  });
  it("220V × 127V e códigos de barras diferentes são outro produto", () => {
    expect(compararProdutos({ titulo: "Micro-ondas 21l Mondial Mo-01-21-b 220v" }, { titulo: "Micro-ondas 21l Mondial Mo-01-21-b 127v" })).toBeNull();
    expect(compararProdutos({ titulo: "Ventilador Mondial 40cm", codigo_barras: "7891111111111" }, { titulo: "Ventilador Mondial 40cm Preto", codigo_barras: "7892222222222" })).toBeNull();
  });
  it("mesmo anúncio do Mercado Livre", () => {
    expect(anuncioML("https://produto.mercadolivre.com.br/MLB-3456789012-liquidificador")).toBe("3456789012");
    expect(compararProdutos({ titulo: "Liquidificador A", ml_link: "https://x/MLB3456789012" }, { titulo: "Liquidificador Turbo B", ml_link: "https://y/MLB-3456789012-z" })).toMatchObject({ forte: true, motivo: "anuncio" });
  });
  it("coisas diferentes não batem", () => {
    expect(compararProdutos({ titulo: "Livro Pessoas Improváveis" }, { titulo: "Livro Receitas da Vovó" })).toBeNull();
    expect(compararProdutos({ titulo: "Moletom Unissex" }, { titulo: "Air Fryer WAP" })).toBeNull();
  });
  it("índice acha os parecidos e lista os pares uma vez só", () => {
    const l = [
      { id: "1", titulo: "Jaleco Feminino Manga Longa Zíper Oxford Acinturado" },
      { id: "2", titulo: "Jaleco Feminino Acinturado Manga Longa Zíper Oxford" },
      { id: "3", titulo: "Air Fryer WAP Family 4L" },
    ];
    expect(indiceParecidos(l)({ titulo: "Jaleco Oxford Feminino Manga Longa Zíper Acinturado" }).map((p) => p.item.id).sort()).toEqual(["1", "2"]);
    expect(paresRepetidos(l)).toHaveLength(1);
    expect(acharParecidos(l, { titulo: "Air Fryer WAP Family 4 L Preta" }).map((x) => x.id)).toEqual(["3"]);
  });
});

describe("medida não é código de modelo", () => {
  it("128gb, 1080p e 3000k não juntam produtos diferentes", () => {
    expect(compararProdutos({ titulo: "Celular Motorola Moto G06 128gb 4gb Ram" }, { titulo: "Cartão Memória Micro SD 128GB Ultra Classe 10" })).toBeNull();
    expect(compararProdutos({ titulo: "Câmera Veicular Full Hd 1080p Dianteira E Traseira" }, { titulo: "Câmera Bullet Full Hd- 2mp -1080p - 3.6mm" })).toBeNull();
  });
  it("acessório do mesmo modelo fica só para conferir", () => {
    expect(compararProdutos({ titulo: "Aspirador de Pó Turbo Cycle, Mondial, 1100W - AP-36" }, { titulo: "Kit 2 Filtros Aspirador Pó Mondial Turbo Cycle Ap-35 Ap-36" })).toMatchObject({ forte: false, motivo: "modelo" });
  });
});

describe("entre lojas", () => {
  it("nome igual só entra quando pedido", () => {
    const l = [{ id: "1", titulo: "Ventilador Arno Turbo Force Vf42" }, { id: "2", titulo: "Ventilador Arno Turbo Force Vf42" }];
    expect(paresRepetidos(l)).toHaveLength(0);
    expect(paresRepetidos(l, { iguais: true })).toHaveLength(1);
  });
});

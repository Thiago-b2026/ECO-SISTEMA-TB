import { describe, expect, it } from "vitest";
import { limparNomeProduto as l } from "@/lib/limpar-nome";

describe("nome colado do Mercado Livre", () => {
  it("tira nota, opiniões, mais vendido, favoritos e preço", () => {
    expect(l("Termometro Laser Digital Industrial 4.8 Avaliação 4.8 de 5. 1677 opiniões. (1677)")).toBe("Termometro Laser Digital Industrial");
    expect(l("Kit48 Canetas Touch MAIS VENDIDO 7º em Marcadores 4.9 Avaliação 4.9 de 5. 405 opiniões. (405)")).toBe("Kit48 Canetas Touch");
    expect(l("Shorts Bermuda Academia Bolso 4.6 Avaliação 4.6 de 5. 1206 opiniões. (1206) Adicionar aos favoritos R$ 69 , 99 64% OFF")).toBe("Shorts Bermuda Academia Bolso");
    expect(l("Banco De Bateria Palmusic Adicionar aos favoritos OFERTA IMPERDÍVEL")).toBe("Banco De Bateria Palmusic");
    expect(l("Livro De Bolso | As Leis Do Triunfo | Frete Grátis")).toBe("Livro De Bolso | As Leis Do Triunfo");
  });
  it("tira o nome repetido, com ou sem espaço", () => {
    const n = "Luminária Mesa Abajur Led Dimerizável Sem Fio Recarregável";
    expect(l(`${n}${n} ${n} Luminária`)).toBe(n);
  });
  it("não mexe em nome normal", () => {
    for (const n of ["Mini Câmera Mini Câmera Espiã", "Short Alta Compressão Tamanho G", "Tênis Infantil Promoção N 31", "Farol Milha Off Road 24w",
      "Areia Sanitária 1,5Kg Mercado Livre Basics", "Controle Audio 3.5mm Cor Preto", "Philips Aparador 12 em 1 | Lâminas | 60 min", "Jogo De Chave Boca E Estrela 11 Peças"]) expect(l(n)).toBe(n);
  });
});

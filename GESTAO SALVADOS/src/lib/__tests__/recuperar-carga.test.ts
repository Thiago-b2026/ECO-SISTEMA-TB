import { describe, expect, it } from "vitest";
import { ehErroDeCarga, podeRecarregarSozinho } from "@/lib/recuperar-carga";

describe("recuperar tela que não carregou", () => {
  it("reconhece só erro de arquivo do sistema", () => {
    expect(ehErroDeCarga(new TypeError("Failed to fetch dynamically imported module: https://x/assets/_app-h0uVm3gP.js"))).toBe(true);
    expect(ehErroDeCarga(new Error("Unable to preload CSS for /assets/a.css"))).toBe(true);
    expect(ehErroDeCarga(new Error("Sem permissão"))).toBe(false);
    expect(ehErroDeCarga(new TypeError("Failed to fetch"))).toBe(false);
  });
  it("não recarrega sem parar", () => {
    expect(podeRecarregarSozinho(null, 1_000_000)).toBe(true);
    expect(podeRecarregarSozinho("990000", 1_000_000)).toBe(false);
    expect(podeRecarregarSozinho("900000", 1_000_000)).toBe(true);
  });
});

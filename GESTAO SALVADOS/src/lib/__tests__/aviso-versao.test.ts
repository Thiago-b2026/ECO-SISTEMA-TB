import { describe, expect, it } from "vitest";
import { scriptDoHtml } from "@/components/aviso-versao";

describe("aviso de versão nova", () => {
  it("acha o script principal no index.html publicado", () => {
    const html = '<script type="module" crossorigin src="/assets/index-Bx9k2LqP.js"></script><link rel="stylesheet" href="/assets/index-D1.css">';
    expect(scriptDoHtml(html)).toBe("/assets/index-Bx9k2LqP.js");
    expect(scriptDoHtml("<html></html>")).toBeNull();
  });
});

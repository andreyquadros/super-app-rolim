import { describe, expect, it } from "vitest";
import { splitLinks } from "./linkify";

describe("splitLinks", () => {
  it("texto sem endereço fica inteiro", () => {
    expect(splitLinks("Vacinação no sábado.")).toEqual([{ text: "Vacinação no sábado." }]);
  });

  it("o endereço vira link e a pontuação da frase fica fora", () => {
    expect(splitLinks("Inscrições em https://rolimdemoura.ro.gov.br/editais. Até sexta!")).toEqual([
      { text: "Inscrições em " },
      { text: "https://rolimdemoura.ro.gov.br/editais", href: "https://rolimdemoura.ro.gov.br/editais" },
      { text: ". Até sexta!" },
    ]);
  });

  it("www. ganha https e o parêntese da frase não entra no link", () => {
    expect(splitLinks("(veja www.exemplo.com.br)")).toEqual([
      { text: "(veja " },
      { text: "www.exemplo.com.br", href: "https://www.exemplo.com.br/" },
      { text: ")" },
    ]);
  });

  it("parêntese aberto dentro do endereço fica no link", () => {
    const parts = splitLinks("https://pt.wikipedia.org/wiki/Rolim_(desambiguação)");
    expect(parts).toHaveLength(1);
    expect(parts[0].text).toBe("https://pt.wikipedia.org/wiki/Rolim_(desambiguação)");
  });

  it("vários endereços e quebras de linha", () => {
    const parts = splitLinks("Saúde: https://a.com.br\nEducação: https://b.com.br");
    expect(parts.filter((p) => p.href).map((p) => p.href)).toEqual(["https://a.com.br/", "https://b.com.br/"]);
    expect(parts.map((p) => p.text).join("")).toBe("Saúde: https://a.com.br\nEducação: https://b.com.br");
  });

  it("só http e https, e com nome de site de verdade", () => {
    expect(splitLinks("javascript:alert(1)").every((p) => !p.href)).toBe(true);
    expect(splitLinks("https://localhost").every((p) => !p.href)).toBe(true);
  });
});

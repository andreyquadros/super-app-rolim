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

  it("aspas curvas, travessão e colchetes da frase ficam fora do link", () => {
    const links = (text: string) => splitLinks(text).filter((p) => p.href).map((p) => p.text);
    expect(links("Veja “https://exemplo.gov.br/edital” até sexta")).toEqual(["https://exemplo.gov.br/edital"]);
    expect(links("Inscrições: www.exemplo.gov.br—vagas limitadas")).toEqual(["www.exemplo.gov.br"]);
    expect(links("[https://exemplo.gov.br]")).toEqual(["https://exemplo.gov.br"]);
    expect(links("«www.exemplo.gov.br»")).toEqual(["www.exemplo.gov.br"]);
  });

  it("negrito e itálico do WhatsApp não entram no link", () => {
    const links = (text: string) => splitLinks(text).filter((p) => p.href).map((p) => p.text);
    expect(links("*https://exemplo.gov.br*")).toEqual(["https://exemplo.gov.br"]);
    expect(links("_www.exemplo.gov.br_")).toEqual(["www.exemplo.gov.br"]);
  });

  it("www. no meio de palavra ou de e-mail não vira link", () => {
    expect(splitLinks("abcwww.exemplo.com.br").every((p) => !p.href)).toBe(true);
    expect(splitLinks("Escreva para contato@www.exemplo.gov.br").every((p) => !p.href)).toBe(true);
  });

  it("o texto em volta continua inteiro", () => {
    const text = "Leia (detalhes em *https://exemplo.gov.br/a_b*), ok.";
    expect(splitLinks(text).map((p) => p.text).join("")).toBe(text);
    expect(splitLinks(text).find((p) => p.href)?.text).toBe("https://exemplo.gov.br/a_b");
  });

  it("o sublinhado do próprio endereço fica (vídeo do YouTube)", () => {
    const parts = splitLinks("Assista: https://youtu.be/AbCdEfGhIj_ hoje");
    expect(parts.find((p) => p.href)?.text).toBe("https://youtu.be/AbCdEfGhIj_");
  });

  it("reticências ou hífen colados antes do endereço não impedem o link", () => {
    const links = (text: string) => splitLinks(text).filter((p) => p.href).map((p) => p.text);
    expect(links("Mais no site...https://exemplo.gov.br")).toEqual(["https://exemplo.gov.br"]);
    expect(links("-https://exemplo.gov.br")).toEqual(["https://exemplo.gov.br"]);
  });

  it("formatação do WhatsApp aberta no começo da frase também fica fora do link", () => {
    const links = (text: string) => splitLinks(text).filter((p) => p.href).map((p) => p.href);
    expect(links("*Inscrições: https://rolimdemoura.ro.gov.br/editais*")).toEqual(["https://rolimdemoura.ro.gov.br/editais"]);
    expect(links("_Mais informações em www.rolimdemoura.ro.gov.br_")).toEqual(["https://www.rolimdemoura.ro.gov.br/"]);
    expect(links("*Veja https://site.com.br.*")).toEqual(["https://site.com.br/"]);
  });

  it("e-mail com '.www.' não vira link para outro site", () => {
    expect(splitLinks("Escreva para joao.www.silva@gmail.com").every((p) => !p.href)).toBe(true);
  });
});


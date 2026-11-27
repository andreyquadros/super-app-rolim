import { afterEach, describe, expect, it, vi } from "vitest";
import { formatCep, isCompleteCep, looksLikeCep, lookupCep, parseViaCep } from "./cep";

const ROLIM = { cep: "76940-000", logradouro: "", bairro: "", localidade: "Rolim de Moura", uf: "RO", ibge: "1100288" };

describe("formatCep", () => {
  it("põe o traço depois do quinto dígito e ignora o que não é número", () => {
    expect(formatCep("76940000")).toBe("76940-000");
    expect(formatCep("769")).toBe("769");
    expect(formatCep("76940")).toBe("76940");
    expect(formatCep("769400")).toBe("76940-0");
    expect(formatCep("76.940-000")).toBe("76940-000");
  });

  it("corta no oitavo dígito", () => {
    expect(formatCep("769400001234")).toBe("76940-000");
  });

  it("CEP completo tem 8 dígitos", () => {
    expect(isCompleteCep("76940-000")).toBe(true);
    expect(isCompleteCep("76940-00")).toBe(false);
  });
});

describe("looksLikeCep", () => {
  it("só algarismos e separadores, até 8 algarismos: é um CEP (digitado, colado, preenchido pelo navegador)", () => {
    for (const text of ["", "7", "76940", "76940-000", "76.940-000", "76940 000", " 76940000 ", "76940/000", "76940—000", "76940–000"]) {
      expect(looksLikeCep(text), text).toBe(true);
    }
  });

  it("letras, vírgula ou vários números: é um endereço no campo errado", () => {
    for (const text of ["Av. Curitiba, 4447", "CEP 76940-000", "4447 76940-000", "7694a", "76940,000"]) expect(looksLikeCep(text), text).toBe(false);
  });
});

describe("parseViaCep", () => {
  it("CEP geral da cidade: sem rua nem bairro", () => {
    expect(parseViaCep(ROLIM)).toEqual({ status: "found", street: null, neighborhood: null });
  });

  it("CEP com rua e bairro: separa o tipo do logradouro", () => {
    const result = parseViaCep({ ...ROLIM, logradouro: "Avenida Curitiba", bairro: "Centro" });
    expect(result).toEqual({ status: "found", street: { streetType: "Avenida", streetName: "Curitiba" }, neighborhood: "Centro" });
  });

  it('{"erro": "true"} (texto) e {"erro": true} são CEP que não existe', () => {
    expect(parseViaCep({ erro: "true" })).toEqual({ status: "not-found" });
    expect(parseViaCep({ erro: true })).toEqual({ status: "not-found" });
  });

  it("CEP de outra cidade diz qual é", () => {
    expect(parseViaCep({ ...ROLIM, localidade: "Cacoal", uf: "ro", ibge: "1100049" })).toEqual({
      status: "other-city",
      city: "Cacoal",
      uf: "RO",
    });
  });

  it("não confia na resposta: tipos errados, sem IBGE ou texto estranho", () => {
    expect(() => parseViaCep(null)).toThrow();
    expect(() => parseViaCep("76940000")).toThrow();
    expect(() => parseViaCep([ROLIM])).toThrow();
    expect(() => parseViaCep({ ...ROLIM, ibge: 1100288 })).toThrow();
    const odd = parseViaCep({ ...ROLIM, logradouro: 42, bairro: "  Centro\u0000 " });
    expect(odd).toEqual({ status: "found", street: null, neighborhood: "Centro" });
  });

  it("limita o tamanho do texto que vem de fora", () => {
    const result = parseViaCep({ ...ROLIM, ibge: "5100250", localidade: "x".repeat(500) });
    expect(result.status === "other-city" && result.city.length).toBe(80);
  });
});

describe("lookupCep", () => {
  afterEach(() => vi.unstubAllGlobals());

  const respond = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));

  it("consulta o ViaCEP só com os dígitos", async () => {
    const fetchMock = respond(ROLIM);
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupCep("76940-000")).resolves.toEqual({ status: "found", street: null, neighborhood: null });
    expect(fetchMock).toHaveBeenCalledWith("https://viacep.com.br/ws/76940000/json/", expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("formato recusado (400) vira CEP não encontrado", async () => {
    vi.stubGlobal("fetch", respond({}, 400));
    await expect(lookupCep("00000000")).resolves.toEqual({ status: "not-found" });
  });

  it("falha de rede ou serviço fora do ar rejeita (a tela segue pelo endereço)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await expect(lookupCep("76940000")).rejects.toThrow("Failed to fetch");
    vi.stubGlobal("fetch", respond({}, 503));
    await expect(lookupCep("76940000")).rejects.toThrow("503");
  });

  it("CEP incompleto não chega a consultar", async () => {
    const fetchMock = respond(ROLIM);
    vi.stubGlobal("fetch", fetchMock);
    await expect(lookupCep("7694")).resolves.toEqual({ status: "not-found" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serviço lento: desiste depois do tempo-limite", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      ),
    );
    const pending = expect(lookupCep("76940000")).rejects.toThrow("demorou demais");
    await vi.advanceTimersByTimeAsync(6000);
    await pending;
    vi.useRealTimers();
  });
});

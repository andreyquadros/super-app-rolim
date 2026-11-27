import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareStreetNames, forwardGeocode, forwardSearchParams, parseSearchResult, streetSearchText } from "./geocoding";

// Resposta real (resumida) do Nominatim para "4447 Av. Curitiba" em Rolim de Moura
const CURITIBA = {
  lat: "-11.7183493",
  lon: "-61.7782742",
  category: "highway",
  type: "residential",
  place_rank: 26,
  addresstype: "road",
  address: { road: "Avenida Curitiba", city: "Rolim de Moura" },
};

describe("streetSearchText", () => {
  it("monta número + tipo + logradouro", () => {
    expect(streetSearchText({ streetType: "Avenida", streetName: "Curitiba", number: "4447" })).toBe("4447 Avenida Curitiba");
  });

  it("deixa de fora S/N, número vazio, o que não é número de porta e o tipo Outro", () => {
    expect(streetSearchText({ streetType: "Rua", streetName: " Norte  Sul ", number: "S/N" })).toBe("Rua Norte Sul");
    expect(streetSearchText({ streetType: "Rua", streetName: "Norte Sul", number: " " })).toBe("Rua Norte Sul");
    expect(streetSearchText({ streetType: "Linha", streetName: "184", number: "Lote 5" })).toBe("Linha 184");
    expect(streetSearchText({ streetType: "Rua", streetName: "Curitiba", number: "100 A" })).toBe("100 A Rua Curitiba");
    expect(streetSearchText({ streetType: "Outro", streetName: "Beco das Flores", number: null })).toBe("Beco das Flores");
  });

  it("do número com complemento vai só o número da porta", () => {
    expect(streetSearchText({ streetType: "Avenida", streetName: "Curitiba", number: "4447 apto 2" })).toBe("4447 Avenida Curitiba");
    expect(streetSearchText({ streetType: "Avenida", streetName: "Curitiba", number: "4447 fundos" })).toBe("4447 Avenida Curitiba");
    expect(streetSearchText({ streetType: "Avenida", streetName: "Curitiba", number: "12-B" })).toBe("12-B Avenida Curitiba");
  });

  it("logradouro com menos de 2 letras ainda não procura", () => {
    expect(streetSearchText({ streetType: "Rua", streetName: "A", number: "10" })).toBeNull();
    expect(streetSearchText({ streetType: "Rua", streetName: "  ", number: "10" })).toBeNull();
  });
});

describe("forwardSearchParams", () => {
  it("busca estruturada, limitada ao município", () => {
    const params = forwardSearchParams({ streetType: "Avenida", streetName: "Curitiba", number: "4447" });
    expect(Object.fromEntries(params)).toMatchObject({
      street: "4447 Avenida Curitiba",
      city: "Rolim de Moura",
      state: "Rondônia",
      country: "Brasil",
      countrycodes: "br",
      limit: "1",
      "accept-language": "pt-BR",
      bounded: "1",
    });
    const [west, north, east, south] = params.get("viewbox")!.split(",").map(Number);
    expect(west).toBeLessThan(east);
    expect(south).toBeLessThan(north);
    expect(west).toBeLessThan(-61.7782742);
    expect(east).toBeGreaterThan(-61.7782742);
  });
});

/** A rua digitada nos testes de parseSearchResult (Curitiba) com o número */
const q = (number: string) => ({ streetName: "Curitiba", number });
const NORTE_SUL = { ...CURITIBA, lat: "-11.7484574", lon: "-61.7783724", name: "Avenida Norte Sul", address: { road: "Avenida Norte Sul" } };

describe("compareStreetNames", () => {
  it.each([
    ["Avenida Curitiba", "Curitiba", "same"],
    ["Avenida Curitiba", "Av. Curitiba", "same"],
    ["Avenida Norte Sul", "Norte-Sul", "same"],
    ["Avenida Norte Sul", "Norte", "similar"],
    ["Avenida Sete de Setembro", "Sete", "similar"],
    ["Avenida Curitiba", "Goiás", "other"],
    ["Avenida Dom Pedro II", "D. Pedro II", "other"],
    // Número que sobrou no nome digitado não faz a rua achada virar "outra"
    ["Avenida Curitiba", "Curitiba 4447", "same"],
    ["Avenida Curitiba", "Av. Curitiba 4447", "same"],
    ["Avenida Norte Sul", "Norte 55", "similar"],
    ["Avenida 25 de Agosto", "25 de Agosto", "same"],
    ["Avenida 25 de Agosto", "25 de Agosto 100", "same"],
    ["Rua 10", "10", "same"],
    ["Avenida Curitiba", "4447", "other"],
    // Marca de número que sobrou ("n 4447", "número 4447", "S/N"): também não conta
    ["Avenida Curitiba", "Curitiba n", "same"],
    ["Avenida Curitiba", "Curitiba no 4447", "same"],
    ["Avenida Curitiba", "Curitiba número", "same"],
    ["Avenida Curitiba", "Curitiba nº 4447", "same"],
    ["Avenida Curitiba", "Curitiba S/N", "same"],
    ["Avenida Curitiba", "Curitiba sn", "same"],
    ["Avenida Curitiba", "n", "other"],
  ])("%s × %s → %s", (road, typed, expected) => {
    expect(compareStreetNames(road, typed)).toBe(expected);
  });
});

describe("parseSearchResult", () => {
  it("rua achada sem o número: posição aproximada (meio da rua)", () => {
    expect(parseSearchResult([CURITIBA], q("4447"))).toEqual({
      point: { lat: -11.7183493, lng: -61.7782742 },
      precision: "street",
      road: "Avenida Curitiba",
      withoutType: false,
      sameName: true,
    });
  });

  it("porta achada com o mesmo número: posição do endereço", () => {
    const house = { ...CURITIBA, category: "place", type: "house", place_rank: 30, address: { house_number: "4447", road: "Avenida Curitiba" } };
    expect(parseSearchResult([house], q(" 4447 "))?.precision).toBe("address");
    expect(parseSearchResult([house], q("4448"))?.precision).toBe("street");
    expect(parseSearchResult([house], q("S/N"))?.precision).toBe("street");
  });

  it("nada achado", () => {
    expect(parseSearchResult([], q("1"))).toBeNull();
    expect(parseSearchResult({ error: "x" }, q("1"))).toBeNull();
    expect(parseSearchResult(null, q("1"))).toBeNull();
  });

  it("recusa ponto fora do município", () => {
    expect(parseSearchResult([{ ...CURITIBA, lat: "-11.4329", lon: "-61.4473" }], q("1"))).toBeNull(); // Cacoal
  });

  it("recusa coordenadas inválidas", () => {
    expect(parseSearchResult([{ ...CURITIBA, lat: "abc" }], q("1"))).toBeNull();
    expect(parseSearchResult([{ ...CURITIBA, lat: "" }], q("1"))).toBeNull();
    expect(parseSearchResult([{ ...CURITIBA, lon: undefined }], q("1"))).toBeNull();
    expect(parseSearchResult(["texto"], q("1"))).toBeNull();
  });

  it("nome da rua: do endereço ou do nome do lugar, limpo e com teto", () => {
    expect(parseSearchResult([{ ...CURITIBA, address: {}, name: " Avenida\u0007 Curitiba " }], q(""))?.road).toBe("Avenida Curitiba");
    const long = parseSearchResult([{ ...CURITIBA, address: { road: 42 }, name: `Avenida Curitiba ${"x".repeat(300)}` }], { streetName: "Curitiba", number: "" });
    expect(long?.road).toHaveLength(160);
  });

  it("busca sem o tipo: só aceita rua com o nome digitado", () => {
    expect(parseSearchResult([CURITIBA], { streetName: "curitiba", number: "" }, true)).toMatchObject({ road: "Avenida Curitiba", withoutType: true });
    expect(parseSearchResult([CURITIBA], { streetName: "Goiás", number: "" }, true)).toBeNull();
    const shop = { ...CURITIBA, category: "shop", type: "supermarket", place_rank: 30, name: "Mercado Curitiba", address: { road: "Rua Goiás" } };
    expect(parseSearchResult([shop], { streetName: "Curitiba", number: "" }, true)).toBeNull();
  });

  it("nome parecido (\"Norte\" → Avenida Norte Sul) vem marcado, nos dois caminhos", () => {
    expect(parseSearchResult([NORTE_SUL], { streetName: "Norte", number: "" })).toMatchObject({ road: "Avenida Norte Sul", sameName: false, withoutType: false });
    expect(parseSearchResult([NORTE_SUL], { streetName: "Norte", number: "55" }, true)).toMatchObject({ road: "Avenida Norte Sul", sameName: false, withoutType: true });
    const sete = { ...NORTE_SUL, name: "Avenida Sete de Setembro", address: { road: "Avenida Sete de Setembro" } };
    expect(parseSearchResult([sete], { streetName: "Sete", number: "" })?.sameName).toBe(false);
  });

  it("o número que ficou no Logradouro (\"Curitiba 4447\") não recusa a rua achada", () => {
    expect(parseSearchResult([CURITIBA], { streetName: "Curitiba 4447", number: "" })).toMatchObject({ road: "Avenida Curitiba", sameName: true, precision: "street" });
    expect(parseSearchResult([CURITIBA], { streetName: "Curitiba 4447", number: "" }, true)).toMatchObject({ sameName: true, withoutType: true });
  });

  it("rua de outro nome = não achou; sem nome na resposta, vale a busca pela rua digitada", () => {
    expect(parseSearchResult([NORTE_SUL], q(""))).toBeNull();
    expect(parseSearchResult([{ ...CURITIBA, address: {}, name: undefined }], q(""))).toMatchObject({ road: null, sameName: true });
  });

  it("recusa a cidade ou o bairro no lugar da rua", () => {
    const city = { ...CURITIBA, lat: "-11.7271", lon: "-61.7782", category: "boundary", type: "administrative", place_rank: 16 };
    expect(parseSearchResult([city], q("1"))).toBeNull();
  });
});

describe("forwardGeocode", () => {
  // O intervalo entre pedidos vale para o app todo: cada teste começa uma hora depois
  let hour = 0;
  beforeEach(() => {
    hour += 1;
    vi.useFakeTimers({ now: Date.now() + hour * 3_600_000 });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const ok = (body: unknown) => vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status: 200 }));

  it("consulta o Nominatim e valida a resposta", async () => {
    const fetchMock = ok([CURITIBA]);
    vi.stubGlobal("fetch", fetchMock);
    const result = forwardGeocode({ streetType: "Avenida", streetName: "Curitiba", number: "4447" });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toMatchObject({ point: { lat: -11.7183493, lng: -61.7782742 }, precision: "street", withoutType: false });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("https://nominatim.openstreetmap.org/search");
    expect(url.searchParams.get("street")).toBe("4447 Avenida Curitiba");
  });

  it("no máximo um pedido por segundo", async () => {
    const fetchMock = ok([]);
    vi.stubGlobal("fetch", fetchMock);
    // Tipo "Outro": sem a segunda tentativa sem o tipo
    const first = forwardGeocode({ streetType: "Outro", streetName: "Um", number: "" });
    const second = forwardGeocode({ streetType: "Outro", streetName: "Dois", number: "" });
    await vi.advanceTimersByTimeAsync(10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await expect(first).resolves.toBeNull();
    await expect(second).resolves.toBeNull();
  });

  it("Rua Curitiba não existe: tenta só \"Curitiba\" (1 s depois) e acha a Avenida", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const street = new URL(url).searchParams.get("street");
      return new Response(JSON.stringify(street === "4447 Curitiba" ? [CURITIBA] : []), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = forwardGeocode({ streetType: "Rua", streetName: "Curitiba", number: "4447" });
    await vi.advanceTimersByTimeAsync(10);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toMatchObject({ road: "Avenida Curitiba", withoutType: true, precision: "street" });
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get("street"))).toEqual(["4447 Rua Curitiba", "4447 Curitiba"]);
  });

  it("Rua Norte não existe: \"Norte\" acha a Avenida Norte Sul, marcada como nome parecido", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const street = new URL(url).searchParams.get("street");
      return new Response(JSON.stringify(street === "55 Norte" ? [NORTE_SUL] : []), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = forwardGeocode({ streetType: "Rua", streetName: "Norte", number: "55" });
    await vi.advanceTimersByTimeAsync(1010);
    await expect(result).resolves.toMatchObject({ road: "Avenida Norte Sul", withoutType: true, sameName: false });
  });

  it("sem tipo (Outro) ou achada de primeira: um pedido só", async () => {
    const fetchMock = ok([]);
    vi.stubGlobal("fetch", fetchMock);
    const result = forwardGeocode({ streetType: "Outro", streetName: "Beco das Flores", number: "" });
    await vi.advanceTimersByTimeAsync(3000);
    await expect(result).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("endereço incompleto não consulta", async () => {
    const fetchMock = ok([CURITIBA]);
    vi.stubGlobal("fetch", fetchMock);
    await expect(forwardGeocode({ streetType: "Rua", streetName: "", number: "10" })).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("busca cancelada enquanto espera a vez não chega a consultar", async () => {
    const fetchMock = ok([CURITIBA]);
    vi.stubGlobal("fetch", fetchMock);
    // A primeira acha de primeira (um pedido só); a segunda é cancelada na fila
    void forwardGeocode({ streetType: "Avenida", streetName: "Curitiba", number: "" });
    const controller = new AbortController();
    const waiting = forwardGeocode({ streetType: "Rua", streetName: "Segunda", number: "" }, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

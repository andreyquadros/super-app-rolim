import { describe, expect, it } from "vitest";
import { CITY_CENTER } from "@/config/city";
import { formatDistance, gpsProblem, ISSUE_WORDING, statusText } from "./mapStatusText";

const CACOAL = { lat: -11.438, lng: -61.447 };

describe("statusText", () => {
  it("frases de cada situação", () => {
    expect(statusText({ kind: "empty" })).toBe("Digite o endereço ou toque no mapa para marcar a porta da unidade.");
    expect(statusText({ kind: "found", precision: "street", street: "Avenida Curitiba", similar: false })).toBe(
      "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade.",
    );
    expect(statusText({ kind: "found", precision: "address", street: "Avenida Curitiba", similar: false })).toBe(
      "Marcador no endereço encontrado. Confira e arraste se precisar.",
    );
    expect(statusText({ kind: "manual" })).toBe("Marcador colocado por você.");
    expect(statusText({ kind: "outside" })).toBe("Este ponto fica fora de Rolim de Moura: toque dentro da linha tracejada.");
  });

  it("depois de o Salvar ver o marcador chegar: o que aconteceu e o pedido para salvar de novo", () => {
    expect(statusText({ kind: "found", precision: "street", street: "Avenida Curitiba", similar: false, confirm: true })).toBe(
      "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade. Confira o marcador e toque em Salvar de novo.",
    );
    expect(statusText({ kind: "found", precision: "street", street: "Avenida Norte Sul", similar: true, confirm: true })).toBe(
      "No mapa, o nome mais parecido é “Avenida Norte Sul”: confira o nome da rua. Marcador aproximado: arraste até a porta da unidade. Confira o marcador e toque em Salvar de novo.",
    );
  });

  it("GPS que preencheu o endereço pede para conferir a rua e o número", () => {
    expect(statusText({ kind: "gps", accuracy: 20, filled: true })).toBe(
      "Marcador na sua localização atual. Endereço preenchido pelo mapa: confira a rua e o número.",
    );
  });

  it("GPS impreciso pede para conferir (de 10 em 10 m; de 1 km para cima, em km)", () => {
    expect(statusText({ kind: "gps", accuracy: 20 })).toBe("Marcador na sua localização atual.");
    expect(statusText({ kind: "gps", accuracy: null })).toBe("Marcador na sua localização atual.");
    expect(statusText({ kind: "gps", accuracy: 247 })).toBe("Marcador na sua localização atual. Precisão de cerca de 250 m: confira o marcador.");
    expect(statusText({ kind: "gps", accuracy: 1500 })).toBe("Marcador na sua localização atual. Precisão de cerca de 1,5 km: confira o marcador.");
  });
});

describe("formatDistance", () => {
  it("metros e quilômetros", () => {
    expect(formatDistance(96)).toBe("100 m");
    expect(formatDistance(1000)).toBe("1 km");
    expect(formatDistance(1540)).toBe("1,5 km");
    expect(formatDistance(25000)).toBe("25 km");
  });
});

describe("gpsProblem", () => {
  it("ponto bom dentro da cidade serve", () => {
    expect(gpsProblem(CITY_CENTER, 15)).toBeNull();
    expect(gpsProblem(CITY_CENTER, null)).toBeNull();
    expect(gpsProblem(CITY_CENTER, 2000)).toBeNull();
  });

  it("impreciso demais (localização pela internet) não serve", () => {
    expect(gpsProblem(CITY_CENTER, 2500)).toBe(
      "Sua localização veio imprecisa demais (cerca de 2,5 km): o aparelho pode estar sem GPS. Digite o endereço ou toque no mapa.",
    );
    expect(gpsProblem(CACOAL, 25000)).toMatch(/cerca de 25 km/);
  });

  it("fora do município não serve", () => {
    expect(gpsProblem(CACOAL, 20)).toBe("Sua localização ficou fora de Rolim de Moura: o aparelho pode estar sem GPS. Digite o endereço ou toque no mapa.");
  });
});

describe("frases do problema na rua", () => {
  it("sem marcador, convida a usar a localização ou digitar o endereço", () => {
    expect(statusText({ kind: "empty" }, ISSUE_WORDING)).toBe("Use sua localização, digite a rua abaixo ou toque no mapa para marcar o local.");
  });

  it("rua achada: aproximado basta, arrastar só se souber; a parada pede o Continuar", () => {
    const found = { kind: "found", precision: "street", street: "Rua Rio Madeira", similar: false, confirm: true } as const;
    expect(statusText(found, ISSUE_WORDING)).toBe(
      "Marcador no meio da Rua Rio Madeira: posição aproximada. Se souber, arraste até o ponto exato. Confira o marcador e toque em Continuar de novo.",
    );
  });

  it("marcador do GPS longe da rua digitada: diz como levar o marcador ou seguir", () => {
    expect(statusText({ kind: "kept", source: "gps", similarTo: null }, ISSUE_WORDING)).toBe(
      "Achamos o endereço no mapa, mas o marcador continua na sua localização. Se o problema é nessa rua, toque em “Levar o marcador para este endereço”. Se é onde o marcador está, toque em Continuar.",
    );
    expect(statusText({ kind: "kept", source: "gps", similarTo: null })).toBe("Achamos o endereço no mapa, mas o marcador continua na sua localização.");
  });
});

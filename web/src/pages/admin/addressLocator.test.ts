import { describe, expect, it } from "vitest";
import {
  acceptOffer,
  afterSearch,
  cancelSearch,
  askToConfirm,
  canAutoMove,
  confirmed,
  filledByGps,
  initialLocator,
  isPreciseFix,
  placedByGps,
  placedByHand,
  pinOnStreet,
  searchFailed,
  pinChangedSince,
  startSearch,
  streetKeyOf,
  streetLabel,
  type Found,
  type LocatorState,
} from "./addressLocator";
import { statusText } from "./mapStatusText";

const CURITIBA: Found = {
  point: { lat: -11.7183493, lng: -61.7782742 },
  precision: "street",
  street: "Avenida Curitiba",
  similar: false,
  streetKey: "avenida curitiba",
};
/** "Norte" digitado; o mapa achou a Avenida Norte Sul */
const NORTE_SUL: Found = { point: { lat: -11.7484574, lng: -61.7783724 }, precision: "street", street: "Avenida Norte Sul", similar: true, streetKey: "rua norte" };
const FAR = { lat: -11.7271, lng: -61.7782 }; // ~1 km ao sul
const NEAR = { lat: -11.71837, lng: -61.77829 }; // ~10 m
const CACOAL = { lat: -11.438, lng: -61.447 };

/** O marcador posto pela busca na Avenida Curitiba */
const bySearch = (): LocatorState => afterSearch(initialLocator(false), CURITIBA, null, "avenida curitiba").state;

describe("quem pode mover o marcador", () => {
  it("a busca move o marcador que ninguém pôs ou que ela mesma pôs", () => {
    expect(canAutoMove("none")).toBe(true);
    expect(canAutoMove("search")).toBe(true);
    expect(canAutoMove("manual")).toBe(false);
    expect(canAutoMove("gps")).toBe(false);
    expect(canAutoMove("saved")).toBe(false);
  });

  it("unidade nova: o marcador vai para o endereço achado e guarda de que rua ele é", () => {
    const step = afterSearch(startSearch(initialLocator(false)), CURITIBA, null, "avenida curitiba");
    expect(step.pin).toEqual(CURITIBA.point);
    expect(step.state).toEqual({
      source: "search",
      status: { kind: "found", precision: "street", street: "Avenida Curitiba", similar: false },
      offer: null,
      pinStreet: "avenida curitiba",
    });
  });

  it("marcador posto à mão não sai do lugar: a busca oferece levá-lo", () => {
    const step = afterSearch(placedByHand(FAR), CURITIBA, FAR, "avenida curitiba");
    expect(step.pin).toBe("keep");
    expect(step.state.source).toBe("manual");
    expect(step.state.offer).toEqual(CURITIBA);
    expect(statusText(step.state.status)).toBe("Achamos o endereço no mapa, mas o marcador continua onde você colocou.");
  });

  it("posição salva e GPS também ficam", () => {
    expect(afterSearch(initialLocator(true), CURITIBA, FAR, "avenida curitiba").pin).toBe("keep");
    expect(afterSearch(placedByGps(12), CURITIBA, FAR, "avenida curitiba").state.offer).toEqual(CURITIBA);
  });

  it("endereço achado perto do marcador: nada a oferecer", () => {
    const step = afterSearch(placedByHand(FAR), CURITIBA, NEAR, "avenida curitiba");
    expect(step.state.offer).toBeNull();
    expect(step.state.status).toEqual({ kind: "matches" });
  });

  it("aceitar a oferta leva o marcador e a busca volta a poder movê-lo", () => {
    const offered = afterSearch(placedByHand(FAR), CURITIBA, FAR, "avenida curitiba").state;
    const step = acceptOffer(offered);
    expect(step.pin).toEqual(CURITIBA.point);
    expect(step.state.source).toBe("search");
    expect(step.state.pinStreet).toBe("avenida curitiba");
    expect(step.state.offer).toBeNull();
    expect(acceptOffer(placedByHand(FAR)).pin).toBe("keep");
  });
});

describe("enquanto procura", () => {
  it("a oferta anterior continua (o toque nela não se perde) e a frase volta se cancelar", () => {
    const offered = afterSearch(placedByHand(FAR), CURITIBA, FAR, "avenida curitiba").state;
    const searching = startSearch(startSearch(offered));
    expect(searching.offer).toEqual(CURITIBA);
    expect(statusText(searching.status)).toBe("Procurando o endereço no mapa…");
    expect(cancelSearch(searching)).toEqual(offered);
    expect(cancelSearch(offered)).toEqual(offered);
  });
});

describe("não achou ou falhou", () => {
  it("sem marcador: pede para tocar no mapa", () => {
    const step = afterSearch(startSearch(initialLocator(false)), null, null, "rua pernambuco");
    expect(step.pin).toBe("keep");
    expect(statusText(step.state.status)).toBe("Não achamos esse endereço no mapa. Toque no mapa para marcar o local.");
    expect(statusText(searchFailed(initialLocator(false), null, "rua x").state.status)).toBe(
      "Não foi possível buscar o endereço agora. Toque no mapa para marcar o local.",
    );
  });

  it("marcador à mão, do GPS ou salvo: fica, e a frase não manda tocar no mapa", () => {
    for (const state of [placedByHand(FAR), placedByGps(10), initialLocator(true)]) {
      const missed = afterSearch(state, null, FAR, "rua pernambuco");
      expect(missed.pin).toBe("keep");
      expect(missed.state.source).toBe(state.source);
      expect(statusText(missed.state.status)).toBe("Não achamos esse endereço no mapa. O marcador continua onde está.");
      expect(statusText(searchFailed(state, FAR, "rua pernambuco").state.status)).toBe(
        "Não foi possível buscar o endereço agora. O marcador continua onde está.",
      );
    }
  });

  it("marcador da busca numa rua que não é mais a do formulário: sai do mapa", () => {
    for (const step of [afterSearch(bySearch(), null, CURITIBA.point, "rua pernambuco"), searchFailed(bySearch(), CURITIBA.point, "rua pernambuco")]) {
      expect(step.pin).toBe("clear");
      expect(step.state.source).toBe("none");
      expect(step.state.pinStreet).toBeNull();
      expect(statusText(step.state.status)).toMatch(/O marcador do endereço anterior saiu do mapa. Toque no mapa para marcar o local.$/);
    }
  });

  it("marcador da busca na mesma rua (só o número mudou): fica no meio da rua", () => {
    const step = afterSearch(bySearch(), null, CURITIBA.point, "avenida curitiba");
    expect(step.pin).toBe("keep");
    expect(step.state.source).toBe("search");
    expect(statusText(step.state.status)).toBe("Não achamos esse endereço no mapa. O marcador continua onde está.");
  });

  it("a oferta some (era de outro endereço)", () => {
    const offered = afterSearch(placedByHand(FAR), CURITIBA, FAR, "avenida curitiba").state;
    expect(afterSearch(offered, null, FAR, "rua x").state.offer).toBeNull();
    expect(searchFailed(offered, FAR, "rua x").state.offer).toBeNull();
  });
});

describe("nome parecido no mapa", () => {
  it("o marcador vai, mas a frase diz o nome que o mapa achou e pede para conferir", () => {
    const step = afterSearch(initialLocator(false), NORTE_SUL, null, "rua norte");
    expect(step.pin).toEqual(NORTE_SUL.point);
    expect(statusText(step.state.status)).toBe(
      "No mapa, o nome mais parecido é “Avenida Norte Sul”: confira o nome da rua. Marcador aproximado: arraste até a porta da unidade.",
    );
  });

  it("com o marcador posto à mão: oferece levar e diz o nome do mapa", () => {
    const step = afterSearch(placedByHand(FAR), NORTE_SUL, FAR, "rua norte");
    expect(step.state.offer).toEqual(NORTE_SUL);
    expect(statusText(step.state.status)).toBe("No mapa, o nome mais parecido é “Avenida Norte Sul”, mas o marcador continua onde você colocou.");
    expect(statusText(acceptOffer(step.state).state.status)).toMatch(/^No mapa, o nome mais parecido é “Avenida Norte Sul”: confira/);
  });
});

describe("isPreciseFix", () => {
  it("até 100 m o endereço do ponto preenche os campos; acima, só o marcador", () => {
    expect(isPreciseFix(20)).toBe(true);
    expect(isPreciseFix(100)).toBe(true);
    expect(isPreciseFix(null)).toBe(true);
    expect(isPreciseFix(101)).toBe(false);
    expect(isPreciseFix(1500)).toBe(false);
  });
});

describe("streetLabel e streetKeyOf", () => {
  it("tipo + logradouro, sem o tipo Outro", () => {
    expect(streetLabel("Avenida", " Curitiba ")).toBe("Avenida Curitiba");
    expect(streetLabel("Outro", "Beco das Flores")).toBe("Beco das Flores");
    expect(streetKeyOf("Avenida", "Curitiba")).toBe("avenida curitiba");
  });
});

describe("toque fora do município", () => {
  it("o marcador fica, e a linha do mapa diz que o ponto está fora", () => {
    expect(placedByHand(CACOAL).status).toEqual({ kind: "outside" });
    expect(placedByHand(FAR).status).toEqual({ kind: "manual" });
    expect(placedByHand(CACOAL).source).toBe("manual");
  });
});

describe("endereço do GPS nos campos", () => {
  it("a linha do GPS ganha o aviso de conferir; outras situações ficam como estão", () => {
    expect(filledByGps(placedByGps(20)).status).toEqual({ kind: "gps", accuracy: 20, filled: true });
    const manual = placedByHand(FAR);
    expect(filledByGps(manual)).toBe(manual);
  });
});

describe("Salvar com o marcador mudando durante a espera", () => {
  it("conta o marcador que a busca ou o GPS pôs ou levou, e o toque da pessoa durante a espera", () => {
    expect(pinChangedSince(null, CURITIBA.point)).toBe(true);
    expect(pinChangedSince(FAR, CURITIBA.point)).toBe(true);
    expect(pinChangedSince(CURITIBA.point, { ...CURITIBA.point })).toBe(false);
    // O GPS respondeu enquanto o Salvar esperava a busca (a busca não move o ponto do GPS)
    expect(pinChangedSince(null, FAR)).toBe(true);
    expect(pinChangedSince(FAR, { ...FAR })).toBe(false);
    // Marcador tirado (a rua mudou e não foi achada): o Salvar pede o ponto, não a conferência
    expect(pinChangedSince(FAR, null)).toBe(false);
    // Tocou ou arrastou depois do Salvar: a gaveta não fecha logo em seguida, ela confere e salva de novo
    expect(pinChangedSince(FAR, NEAR)).toBe(true);
    expect(pinChangedSince(null, NEAR)).toBe(true);
  });

  it("a frase pede para conferir e salvar de novo (mesmo saindo do \"procurando\")", () => {
    const found = bySearch();
    expect(askToConfirm(found).status).toEqual({ ...found.status, confirm: true });
    expect(askToConfirm(startSearch(found)).status).toEqual({ ...found.status, confirm: true });
    expect(askToConfirm(initialLocator(false)).status).toEqual({ kind: "empty" });
  });

  it("GPS que chegou durante a espera: a frase dele, o endereço oferecido e o pedido para salvar de novo", () => {
    const gps = placedByGps(15);
    expect(statusText(askToConfirm(filledByGps(gps)).status)).toBe(
      "Marcador na sua localização atual. Endereço preenchido pelo mapa: confira a rua e o número. Confira o marcador e toque em Salvar de novo.",
    );
    // O endereço preenchido depois do pedido não o apaga
    expect(statusText(filledByGps(askToConfirm(gps)).status)).toMatch(/confira a rua e o número\. Confira o marcador e toque em Salvar de novo\.$/);
    const offered = afterSearch(gps, CURITIBA, FAR, "avenida curitiba").state;
    expect(statusText(askToConfirm(offered).status)).toBe(
      "Achamos o endereço no mapa, mas o marcador continua na sua localização. Confira o marcador e toque em Salvar de novo.",
    );
    expect(askToConfirm(offered).offer).toEqual(CURITIBA);
  });
});

describe("confirmed", () => {
  it("tira o pedido de tocar de novo e deixa o resto", () => {
    const stopped = askToConfirm({ source: "search", status: { kind: "found", precision: "street", street: "Avenida Curitiba", similar: false }, offer: null, pinStreet: "avenida curitiba" });
    expect(stopped.status).toMatchObject({ confirm: true });
    expect(confirmed(stopped).status).toEqual({ kind: "found", precision: "street", street: "Avenida Curitiba", similar: false, confirm: false });
  });

  it("sem parada (ou procurando), o estado é o mesmo", () => {
    const state = initialLocator(false);
    expect(confirmed(state)).toBe(state);
  });
});

describe("rua do próprio marcador", () => {
  const gpsPin = { lat: -11.7262, lng: -61.7791 };

  it("a rua que o GPS preencheu, procurada de novo, não oferece o meio dela", () => {
    const gps = filledByGps(placedByGps(20), streetKeyOf("Avenida", "Curitiba"));
    expect(gps.pinStreet).toBe("avenida curitiba");
    const { state, pin } = afterSearch(gps, CURITIBA, gpsPin, "avenida curitiba");
    expect(pin).toBe("keep");
    expect(state.status.kind).toBe("on-street");
    expect(statusText(state.status)).toBe("O marcador já está nessa rua.");
    expect(state.offer).toBeNull();
  });

  it("a porta achada na mesma rua, longe, continua sendo oferecida", () => {
    const gps = filledByGps(placedByGps(20), streetKeyOf("Avenida", "Curitiba"));
    const door: Found = { ...CURITIBA, precision: "address" };
    const { state } = afterSearch(gps, door, gpsPin, "avenida curitiba");
    expect(state.status.kind).toBe("kept");
    expect(state.offer).not.toBeNull();
  });

  it("outra rua continua oferecendo levar o marcador", () => {
    const gps = filledByGps(placedByGps(20), streetKeyOf("Avenida", "Norte Sul"));
    const { state } = afterSearch(gps, CURITIBA, gpsPin, "avenida curitiba");
    expect(state.status.kind).toBe("kept");
    expect(state.offer).not.toBeNull();
  });

  it("toque no mapa também guarda a rua; a busca não muda isso", () => {
    expect(pinOnStreet(placedByHand(gpsPin), "rua x").pinStreet).toBe("rua x");
    const search = { source: "search", status: { kind: "empty" }, offer: null, pinStreet: "rua a" } as const;
    expect(pinOnStreet(search, "rua x").pinStreet).toBe("rua a");
  });
});


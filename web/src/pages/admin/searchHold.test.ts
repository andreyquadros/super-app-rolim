import { describe, expect, it, vi } from "vitest";
import type { GeocodeResult, StreetQuery } from "@/data/geocoding";
import type { LatLng } from "@/domain/geo";
import { createPressHold, type PressHold } from "@/lib/pressHold";
import { createAddressSearch, type AddressSearch } from "./addressSearch";
import { holdSearchEvents, waitForSave, type SettleOutcome } from "./searchHold";
import { createUnseenChanges, PIN_LOOK_MS } from "./seenPin";

const CURITIBA: LatLng = { lat: -11.7183493, lng: -61.7782742 };
const HAND: LatLng = { lat: -11.7249, lng: -61.7908 };
const found = (point: LatLng): GeocodeResult => ({ point, precision: "street", road: null, withoutType: false, sameName: true });
const street = (streetName: string, streetType = "Avenida"): StreetQuery => ({ streetType, streetName, number: "" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Geocodificador falso: cada pedido espera o teste responder (o cancelado rejeita). */
function fakeGeocode() {
  const pending: Array<{ query: StreetQuery; signal: AbortSignal; resolve: (r: GeocodeResult | null) => void }> = [];
  const geocode = vi.fn(
    (query: StreetQuery, signal: AbortSignal) =>
      new Promise<GeocodeResult | null>((resolve, reject) => {
        pending.push({ query, signal, resolve });
        signal.addEventListener("abort", () => reject(new DOMException("cancelado", "AbortError")));
      }),
  );
  return { geocode, pending };
}

/**
 * O formulário em miniatura: o marcador, quem o pôs e a fila da busca ligada
 * ao toque como no useAddressLocator (a resposta só move o marcador que
 * ninguém pôs ou que a busca pôs; o toque da pessoa é "manual").
 */
function miniForm() {
  const { geocode, pending } = fakeGeocode();
  const hold: PressHold = createPressHold();
  const log: string[] = [];
  const pin = { point: null as LatLng | null, source: "none" as "none" | "search" | "manual" };
  const unseen = createUnseenChanges();
  let now = 0;
  let runner: AddressSearch | null = null;
  const events = holdSearchEvents(hold, (query) => runner?.isCurrent(query) ?? false, {
    started: () => log.push("started"),
    cancelled: () => log.push("cancelled"),
    answered: (result, query) => {
      log.push(`answered ${query.streetName}`);
      if (!result || pin.source === "manual") return;
      unseen.pinMoved(pin.point, now);
      Object.assign(pin, { point: result.point, source: "search" });
    },
    failed: (query) => log.push(`failed ${query.streetName}`),
  });
  runner = createAddressSearch(geocode, events);
  const search = runner;
  const placeByHand = (point: LatLng) => {
    unseen.placedByHer();
    Object.assign(pin, { point, source: "manual" });
  };
  // O endereço do ponto do GPS entrando nos campos, como o fillFromPoint (pela fila do toque)
  const fillFromMap = () => hold.run(() => unseen.filled(now));
  const seenNow = () => unseen.snapshot(pin.point, now);
  const wait = {
    runner: search,
    hold,
    seenNow,
    changedSince: (seen: ReturnType<typeof seenNow>) => unseen.changedSince(seen, pin.point),
    searchCanMove: () => pin.source !== "manual",
  };
  // O toque no Salvar guarda o que ela via; o Enter (teclado) não guarda nada
  const save = (query: StreetQuery) => waitForSave(wait, query, seenNow());
  const saveByKeyboard = (query: StreetQuery) => waitForSave(wait, query);
  const clock = (ms: number) => {
    now = ms;
  };
  return { hold, log, pin, pending, search, placeByHand, fillFromMap, save, saveByKeyboard, clock, wait, unseen, seenNow };
}

describe("waitForSave", () => {
  it("toque no mapa durante a espera: a resposta só entra depois de soltar, e o Salvar pede para conferir", async () => {
    const form = miniForm();
    let outcome: SettleOutcome | null = null;
    // O clique no Salvar: a busca começa e o Salvar espera por ela
    form.hold.press();
    void form.save(street("Curitiba")).then((result) => (outcome = result));
    form.hold.release();
    // Ela aperta o mapa e a resposta chega com o botão ainda apertado
    form.hold.press();
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    expect(form.hold.isPressing()).toBe(true);
    expect(form.pin.point).toBeNull();
    expect(form.log).toEqual(["started"]);
    expect(outcome).toBeNull();
    // O clique marca o ponto dela; a resposta entra depois e não o move
    form.placeByHand(HAND);
    form.hold.release();
    await tick();
    expect(form.log).toEqual(["started", "answered Curitiba"]);
    expect(form.pin.point).toEqual(HAND);
    // Ela mexeu no mapa depois do Salvar: a gaveta não fecha logo em seguida
    expect(outcome).toBe("moved");
  });

  it("a gaveta fecha com o toque em andamento: o Salvar desiste sem a resposta", async () => {
    const form = miniForm();
    form.hold.press();
    const settled = form.save(street("Curitiba"));
    form.hold.release();
    form.hold.press();
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    // Cancelar: a fila para e o toque é descartado (usePressHold desmontando)
    form.search.stop();
    form.hold.reset();
    expect(await settled).toBe("closed");
    expect(form.log).toEqual(["started"]);
    expect(form.pin.point).toBeNull();
  });

  it("sem toque no meio: a busca leva o marcador e o Salvar pede para conferir", async () => {
    const form = miniForm();
    const settled = form.save(street("Curitiba"));
    form.pending[0].resolve(found(CURITIBA));
    expect(await settled).toBe("moved");
    expect(form.pin.point).toEqual(CURITIBA);
  });

  it("marcador da pessoa: não espera a busca nem o toque, e grava", async () => {
    const form = miniForm();
    form.placeByHand(HAND);
    form.hold.press();
    expect(await form.save(street("Curitiba"))).toBe("ready");
    expect(form.search.isCurrent(street("Curitiba"))).toBe(true);
  });
});

describe("marcador que a busca acabou de levar", () => {
  it("a resposta chega um instante antes do toque no Salvar: não passa por vista, o Salvar pede para conferir", async () => {
    const form = miniForm();
    form.search.search(street("Curitiba"));
    form.clock(1000);
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    expect(form.pin.point).toEqual(CURITIBA);
    // 100 ms depois, o toque no Salvar
    form.clock(1100);
    expect(await form.save(street("Curitiba"))).toBe("moved");
  });

  it("depois do tempo de olhar, o marcador que a busca levou vale como visto e grava", async () => {
    const form = miniForm();
    form.search.search(street("Curitiba"));
    form.clock(1000);
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    form.clock(1000 + PIN_LOOK_MS);
    expect(await form.save(street("Curitiba"))).toBe("ready");
  });

  it("o Enter logo depois da resposta também pede para conferir", async () => {
    const form = miniForm();
    form.search.search(street("Curitiba"));
    form.clock(1000);
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    form.clock(1300);
    expect(await form.saveByKeyboard(street("Curitiba"))).toBe("moved");
  });

  it("a busca tira o marcador e a resposta guardada o devolve no toque do Salvar: ela não o via, confere", async () => {
    const form = miniForm();
    form.search.search(street("Curitiba"));
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    // "Inexistente": o marcador sai do mapa
    form.clock(5000);
    form.search.search(street("Inexistente"));
    form.pending[1].resolve(null);
    await tick();
    form.pin.point = null;
    form.pin.source = "none";
    // 300 ms depois o toque no Salvar, e a Curitiba guardada volta a pôr o marcador
    form.clock(5300);
    const seen = form.seenNow();
    form.hold.press();
    form.search.search(street("Curitiba"));
    form.hold.release();
    expect(form.pin.point).toEqual(CURITIBA);
    expect(await waitForSave(form.wait, street("Curitiba"), seen)).toBe("moved");
  });

  it("o endereço do mapa (GPS) chega com o dedo no Salvar: entra no clique e o Salvar pede para conferir", async () => {
    const form = miniForm();
    form.placeByHand(HAND);
    form.clock(5000);
    form.hold.press();
    const seen = form.seenNow();
    form.fillFromMap();
    form.hold.release();
    expect(await waitForSave(form.wait, street("Curitiba"), seen)).toBe("moved");
  });

  it("o endereço do mapa que entrou bem antes do toque já foi visto: grava", async () => {
    const form = miniForm();
    form.placeByHand(HAND);
    form.clock(1000);
    form.fillFromMap();
    form.clock(1000 + PIN_LOOK_MS);
    expect(await form.save(street("Curitiba"))).toBe("ready");
  });

  it("depois da parada para conferir, o toque seguinte (passado o tempo de olhar a parada) grava", async () => {
    const form = miniForm();
    form.search.search(street("Curitiba"));
    form.clock(1000);
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    form.clock(1010);
    expect(await form.save(street("Curitiba"))).toBe("moved");
    // O que o settle do useAddressLocator faz na parada
    form.unseen.shown();
    // O dedo desce 730 ms depois da parada (ainda dentro do tempo do movimento)
    form.clock(1740);
    expect(await form.save(street("Curitiba"))).toBe("ready");
  });

  it("o marcador posto por ela logo depois da resposta é o que ela viu", async () => {
    const form = miniForm();
    form.search.search(street("Curitiba"));
    form.clock(1000);
    form.pending[0].resolve(found(CURITIBA));
    await tick();
    form.clock(1100);
    form.placeByHand(HAND);
    form.clock(1200);
    expect(await form.save(street("Curitiba"))).toBe("ready");
  });
});

describe("holdSearchEvents", () => {
  it("resposta segurada no toque de um endereço que já mudou: descartada, e a busca nova não é cancelada", async () => {
    const { geocode, pending } = fakeGeocode();
    const hold = createPressHold();
    const log: string[] = [];
    let search: AddressSearch | null = null;
    search = createAddressSearch(
      geocode,
      holdSearchEvents(hold, (query) => search?.isCurrent(query) ?? false, {
        started: () => log.push("started"),
        cancelled: () => log.push("cancelled"),
        // Como o answer() do useAddressLocator quando o mapa troca o Tipo: remember cancela a busca em andamento
        answered: (_, query) => {
          log.push(`answered ${query.streetName}`);
          search?.remember({ ...query, streetType: "Avenida" });
        },
        failed: (query) => log.push(`failed ${query.streetName}`),
      }),
    );
    search.search(street("Curitiba", "Rua"));
    // Dedo no Número: a resposta chega durante o toque e espera
    hold.press();
    pending[0].resolve(found(CURITIBA));
    await tick();
    // Ao soltar, o Logradouro (já com "Norte") sai de foco e procura
    search.search(street("Norte", "Rua"));
    hold.release();
    expect(log).toEqual(["started", "started"]);
    expect(pending[1].signal.aborted).toBe(false);
    // A busca nova termina normalmente
    pending[1].resolve(found(HAND));
    await tick();
    expect(log).toEqual(["started", "started", "answered Norte"]);
  });

  it("falha segurada de um endereço que já mudou também é descartada", async () => {
    const { geocode, pending } = fakeGeocode();
    const hold = createPressHold();
    const log: string[] = [];
    let search: AddressSearch | null = null;
    search = createAddressSearch(
      geocode,
      holdSearchEvents(hold, (query) => search?.isCurrent(query) ?? false, {
        started: () => log.push("started"),
        cancelled: () => log.push("cancelled"),
        answered: (_, query) => log.push(`answered ${query.streetName}`),
        failed: (query) => log.push(`failed ${query.streetName}`),
      }),
    );
    search.search(street("Curitiba"));
    hold.press();
    pending[0].resolve(null);
    await tick();
    search.remember(street("Norte"));
    hold.release();
    expect(log).toEqual(["started"]);
  });
});

import { describe, expect, it, vi } from "vitest";
import type { GeocodeResult, StreetQuery } from "@/data/geocoding";
import { HttpError } from "@/lib/http";
import { BUSY_BACKOFF_MS, createAddressSearch, nextFailure, searchKey, type SearchEvents } from "./addressSearch";

const at = (lat: number): GeocodeResult => ({ point: { lat, lng: -61.77 }, precision: "street", road: null, withoutType: false, sameName: true });
const street = (streetName: string, number = ""): StreetQuery => ({ streetType: "Rua", streetName, number });

/** Geocodificador falso: cada pedido fica esperando até o teste responder. */
function fakeGeocode({ honorAbort = true } = {}) {
  const pending: Array<{ query: StreetQuery; signal: AbortSignal; resolve: (r: GeocodeResult | null) => void; reject: (e: unknown) => void }> = [];
  const geocode = vi.fn(
    (query: StreetQuery, signal: AbortSignal) =>
      new Promise<GeocodeResult | null>((resolve, reject) => {
        pending.push({ query, signal, resolve, reject });
        if (honorAbort) signal.addEventListener("abort", () => reject(new DOMException("cancelado", "AbortError")));
      }),
  );
  return { geocode, pending };
}

function recorder() {
  const log: string[] = [];
  const events: SearchEvents = {
    started: () => log.push("started"),
    cancelled: () => log.push("cancelled"),
    answered: (result, query) => log.push(`answered ${query.streetName} ${result?.point.lat ?? "null"}`),
    failed: (query) => log.push(`failed ${query.streetName}`),
  };
  return { log, events };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createAddressSearch", () => {
  it("só procura quando o endereço muda", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Curitiba"));
    search.search(street("Curitiba"));
    pending[0].resolve(at(-11.71));
    await flush();
    expect(geocode).toHaveBeenCalledTimes(1);
    expect(log).toEqual(["started", "answered Curitiba -11.71"]);
  });

  it("A → B (lento) → A guardado: a resposta atrasada de B é descartada", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Curitiba"));
    pending[0].resolve(at(-11.71));
    await flush();
    search.search(street("Cuiaba"));
    search.search(street("Curitiba")); // da memória: cancela a do Cuiabá
    expect(pending[1].signal.aborted).toBe(true);
    pending[1].resolve(at(-11.72)); // chega depois, mesmo assim
    await flush();
    expect(log).toEqual(["started", "answered Curitiba -11.71", "started", "answered Curitiba -11.71"]);
  });

  it("resposta que chega mesmo depois de cancelada (serviço que ignora o cancelamento) também é descartada", async () => {
    const { geocode, pending } = fakeGeocode({ honorAbort: false });
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Cuiaba"));
    search.search(street("Curitiba"));
    pending[0].resolve(at(-11.72));
    pending[1].resolve(at(-11.71));
    await flush();
    expect(log).toEqual(["started", "started", "answered Curitiba -11.71"]);
  });

  it("logradouro apagado durante a busca: cancela e avisa (a frase volta)", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Curitiba"));
    search.search(street(""));
    pending[0].resolve(at(-11.71));
    await flush();
    expect(log).toEqual(["started", "cancelled"]);
  });

  it("falha deixa tentar de novo o mesmo endereço; falha antiga não aparece", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Curitiba"));
    pending[0].reject(new Error("rede"));
    await flush();
    search.search(street("Curitiba"));
    expect(geocode).toHaveBeenCalledTimes(2);
    search.search(street("Goias"));
    pending[1].reject(new Error("rede")); // já foi substituída
    await flush();
    expect(log).toEqual(["started", "failed Curitiba", "started", "started"]);
  });

  it("settle espera a busca em andamento (e a que a substituir)", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Curitiba"));
    let settled = false;
    void search.settle().then(() => (settled = true));
    search.search(street("Cuiaba"));
    await flush();
    expect(settled).toBe(false);
    pending[1].resolve(null);
    await flush();
    expect(settled).toBe(true);
    expect(log.at(-1)).toBe("answered Cuiaba null");
    await expect(search.settle()).resolves.toBe(true);
  });

  it("gaveta fechada no meio da espera: settle diz false e nada mais é procurado", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Norte Sul"));
    const waiting = search.settle();
    search.stop();
    await expect(waiting).resolves.toBe(false);
    expect(pending[0].signal.aborted).toBe(true);
    search.search(street("Curitiba"));
    expect(geocode).toHaveBeenCalledTimes(1);
    expect(log).toEqual(["started"]);
    await expect(search.settle()).resolves.toBe(false);
    // Montado de novo (o React em desenvolvimento monta duas vezes): volta a procurar
    search.start();
    search.search(street("Goias"));
    expect(geocode).toHaveBeenCalledTimes(2);
  });

  it("na edição, sair do campo sem mudar o endereço salvo não procura", () => {
    const { geocode } = fakeGeocode();
    const { events } = recorder();
    const search = createAddressSearch(geocode, events, street("Curitiba", "100"));
    search.search(street("Curitiba", "100"));
    expect(geocode).not.toHaveBeenCalled();
    search.search(street("Curitiba", "150"));
    expect(geocode).toHaveBeenCalledTimes(1);
  });

  it("remember: endereço dado por resolvido (GPS, tipo corrigido) não procura", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.remember({ streetType: "Avenida", streetName: "Curitiba" }, at(-11.71));
    search.search({ streetType: "Avenida", streetName: "Curitiba" });
    expect(geocode).not.toHaveBeenCalled();
    search.search(street("Goias"));
    search.remember(street("Norte Sul")); // a do Goiás não vale mais
    expect(pending[0].signal.aborted).toBe(true);
    expect(log).toEqual(["started", "cancelled"]);
  });

  it("searchKey: número + tipo + nome, em minúsculas", () => {
    expect(searchKey({ streetType: "Avenida", streetName: "Curitiba", number: "4447" })).toBe("4447 avenida curitiba");
    expect(searchKey(street("A"))).toBeNull();
  });

  it("isCurrent: só o último endereço procurado (ou dado por resolvido), e nada depois de parar", () => {
    const { geocode } = fakeGeocode();
    const { events } = recorder();
    const search = createAddressSearch(geocode, events);
    search.search(street("Curitiba"));
    expect(search.isCurrent(street("Curitiba"))).toBe(true);
    search.search(street("Norte"));
    expect(search.isCurrent(street("Curitiba"))).toBe(false);
    search.remember(street("Curitiba", "4447"));
    expect(search.isCurrent(street("Curitiba", "4447"))).toBe(true);
    search.stop();
    expect(search.isCurrent(street("Curitiba", "4447"))).toBe(false);
  });
});

describe("espera depois de falha (regra de uso do Nominatim)", () => {
  /** Relógio do teste: a fila pergunta a hora a ele */
  function clock() {
    let time = 0;
    return { now: () => time, pass: (ms: number) => (time += ms) };
  }

  it("429 sem Retry-After: o mesmo endereço não é pedido de novo por 1 minuto, e a frase de falha fica", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const time = clock();
    const search = createAddressSearch(geocode, events, null, time.now);
    search.search(street("Curitiba"));
    pending[0].reject(new HttpError(429));
    await flush();
    // Sair dos campos sem mudar nada (o teste de 7 pedidos em 7 s)
    for (let i = 0; i < 7; i += 1) {
      time.pass(1000);
      search.search(street("Curitiba"));
    }
    expect(geocode).toHaveBeenCalledTimes(1);
    expect(log).toEqual(["started", "failed Curitiba"]);
    time.pass(BUSY_BACKOFF_MS);
    search.search(street("Curitiba"));
    expect(geocode).toHaveBeenCalledTimes(2);
  });

  it("Retry-After do serviço manda na espera; voltar ao endereço bloqueado diz que falhou, sem pedido", async () => {
    const { geocode, pending } = fakeGeocode();
    const { log, events } = recorder();
    const time = clock();
    const search = createAddressSearch(geocode, events, null, time.now);
    search.search(street("Curitiba"));
    pending[0].reject(new HttpError(503, 5000));
    await flush();
    search.search(street("Goias"));
    pending[1].resolve(at(-11.72));
    await flush();
    search.search(street("Curitiba"));
    expect(geocode).toHaveBeenCalledTimes(2);
    expect(log.slice(-1)).toEqual(["failed Curitiba"]);
    time.pass(5000);
    search.search(street("Goias"));
    search.search(street("Curitiba"));
    expect(geocode).toHaveBeenCalledTimes(3);
  });

  it("falha de rede: tenta de novo uma vez; na segunda falha, espera", async () => {
    const { geocode, pending } = fakeGeocode();
    const { events } = recorder();
    const time = clock();
    const search = createAddressSearch(geocode, events, null, time.now);
    search.search(street("Curitiba"));
    pending[0].reject(new Error("rede"));
    await flush();
    search.search(street("Curitiba")); // sair do próximo campo tenta de novo
    search.search(street("Curitiba")); // com a nova tentativa em andamento, nada mais sai
    expect(geocode).toHaveBeenCalledTimes(2);
    pending[1].reject(new Error("O serviço demorou demais para responder."));
    await flush();
    time.pass(1000);
    search.search(street("Curitiba"));
    expect(geocode).toHaveBeenCalledTimes(2);
  });

  it("resposta boa apaga a falha", async () => {
    const { geocode, pending } = fakeGeocode();
    const { events } = recorder();
    const search = createAddressSearch(geocode, events, null, () => 0);
    search.search(street("Curitiba"));
    pending[0].reject(new Error("rede"));
    await flush();
    search.search(street("Curitiba"));
    pending[1].resolve(at(-11.71));
    await flush();
    search.search(street("Goias"));
    search.search(street("Curitiba")); // da memória
    expect(geocode).toHaveBeenCalledTimes(3);
  });

  it("nextFailure: 429/503 usam o pedido do serviço ou 1 minuto; outros erros, uma nova tentativa", () => {
    expect(nextFailure(undefined, new HttpError(429), 100)).toEqual({ attempts: 1, until: 100 + BUSY_BACKOFF_MS });
    expect(nextFailure(undefined, new HttpError(503, 2000), 100)).toEqual({ attempts: 1, until: 2100 });
    expect(nextFailure(undefined, new HttpError(500), 100)).toEqual({ attempts: 1, until: 100 });
    expect(nextFailure({ attempts: 1, until: 100 }, new Error("rede"), 200)).toEqual({ attempts: 2, until: 200 + BUSY_BACKOFF_MS });
  });
});

import { useCallback, useEffect, useRef, useState } from "react";
import { forwardGeocode, reverseGeocode, type GeocodeResult, type StreetQuery } from "@/data/geocoding";
import { splitTypedStreet } from "@/domain/addressLine";
import type { StreetType } from "@/domain/catalog";
import type { LatLng } from "@/domain/geo";
import type { Address } from "@/domain/types";
import { createPressHold, type PressHold } from "@/lib/pressHold";
import {
  acceptOffer as accept,
  afterSearch,
  askToConfirm,
  cancelSearch,
  canAutoMove,
  confirmed,
  filledByGps,
  initialLocator,
  pinOnStreet,
  placedByGps,
  placedByHand,
  searchFailed,
  startSearch,
  streetKeyOf,
  streetLabel,
  type Found,
  type LocatorState,
  type LocatorStep,
} from "./addressLocator";
import { createAddressSearch, type AddressSearch } from "./addressSearch";
import { holdSearchEvents, waitForSave, type SettleOutcome } from "./searchHold";
import { createUnseenChanges, type SeenPin } from "./seenPin";

export type { SettleOutcome } from "./searchHold";
export type { SeenPin } from "./seenPin";

export interface LocatorAccess {
  getPoint: () => LatLng | null;
  setPoint: (point: LatLng | null) => void;
  /** O mapa achou a rua com outro tipo: troca o Tipo se a pessoa não o escolheu (true = trocou) */
  adoptStreetType: (type: StreetType) => boolean;
}

interface LocatorOptions {
  /** Unidade já cadastrada: o marcador salvo não sai do lugar sozinho */
  hasSavedPoint: boolean;
  /** Endereço com que o formulário abriu (na edição, sair dos campos sem mudar não procura) */
  initial: StreetQuery;
  access: LocatorAccess;
}

export interface SettleOptions {
  /**
   * Esperar a busca mesmo com o marcador posto pela pessoa ou pelo GPS (a
   * resposta não o move, mas pode oferecer "Levar o marcador…"): o pedido do
   * cidadão confere essa oferta antes de seguir.
   */
  waitForSearch?: boolean;
}

export interface AddressLocator {
  state: LocatorState;
  /** Procura o endereço (só se mudou desde a última busca; nunca a cada tecla) */
  search: (query: StreetQuery) => void;
  /**
   * Antes de salvar: procura se mudou e espera a resposta, quando ela pode mover
   * o marcador, e o fim de um toque que começou nesse meio-tempo (searchHold.ts).
   * `seen`: o marcador no toque do Salvar (sem ele, o de agora).
   */
  settle: (query: StreetQuery, seen?: SeenPin, options?: SettleOptions) => Promise<SettleOutcome>;
  /** O estado de agora (o `state` acima é o da última pintura) */
  current: () => LocatorState;
  /** Toque, arraste ou Enter no mapa */
  placeByHand: (point: LatLng) => void;
  placeByGps: (point: LatLng, accuracy: number | null) => void;
  acceptOffer: () => void;
  /** Endereço do ponto (falha ou gaveta fechada = null, nunca bloqueia) */
  reverse: (point: LatLng) => Promise<Partial<Address> | null>;
  /** O endereço já corresponde ao marcador (veio do GPS): não precisa procurar */
  markSearched: (query: StreetQuery) => void;
  /** O endereço do ponto do GPS entrou nos campos (`streetKey`: a rua, onde o marcador está) */
  filledByGps: (streetKey?: string | null) => void;
  /** O endereço do toque trouxe a rua do ponto (a busca dela não oferece levar o marcador) */
  pinOnStreet: (streetKey: string | null) => void;
  /** O botão parou para ela conferir (a oferta chegou durante a espera): a linha pede o toque de novo */
  askToConfirm: () => void;
  /**
   * Resposta da busca que chega durante um toque espera o fim dele (o
   * formulário liga os toques a isto com usePressHold): nada muda debaixo do dedo.
   */
  hold: PressHold;
  /**
   * O que a pessoa pode estar vendo agora: o marcador e os campos, sem o que a
   * busca ou o GPS mudou há menos de PIN_LOOK_MS (seenPin.ts). O toque no
   * Salvar guarda isto para comparar depois da espera.
   */
  seenNow: () => SeenPin;
  /**
   * Quantas vezes ela pôs o marcador (toque, arraste, "Levar o marcador…"): a
   * localização pedida antes disso não passa por cima do ponto dela.
   */
  handPlacements: () => number;
}

/**
 * O que mostrar da resposta e a que rua ela pertence. O Tipo só é corrigido
 * pelo mapa quando o nome é o mesmo: "Norte" não vira a "Avenida Norte Sul".
 */
function describe(result: GeocodeResult, query: StreetQuery, adopt: (type: StreetType) => boolean) {
  const typeless = result.withoutType || query.streetType.trim() === "Outro";
  const mapped = result.sameName && result.withoutType && result.road ? splitTypedStreet(result.road) : null;
  const adopted = mapped !== null && mapped.streetType !== query.streetType && adopt(mapped.streetType);
  const effective = adopted && mapped ? { ...query, streetType: mapped.streetType } : query;
  // O nome do mapa quando ele difere do digitado ou quando a busca foi sem tipo
  const street = (!result.sameName || typeless) && result.road ? result.road : streetLabel(query.streetType, query.streetName);
  return { effective, adopted, street };
}

/** Endereço do ponto do GPS; nada é pedido nem devolvido depois que a gaveta fecha. */
function usePointAddress(): (point: LatLng) => Promise<Partial<Address> | null> {
  const alive = useRef(true);
  const flight = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      flight.current?.abort();
    };
  }, []);
  return useCallback(async (point: LatLng) => {
    if (!alive.current) return null;
    flight.current?.abort();
    const controller = new AbortController();
    flight.current = controller;
    try {
      const found = await reverseGeocode(point, controller.signal);
      return alive.current ? found : null;
    } catch {
      // Sem o endereço do ponto a pessoa digita: o marcador já está no lugar
      return null;
    }
  }, []);
}

/** O estado do localizador, com a versão mais nova sempre à mão (a fila responde fora do React). */
function useLocatorState(hasSavedPoint: boolean, access: LocatorAccess) {
  const [state, setState] = useState(() => initialLocator(hasSavedPoint));
  const [hold] = useState(createPressHold);
  const [unseen] = useState(createUnseenChanges);
  const current = useRef(state);
  const accessRef = useRef(access);
  useEffect(() => {
    accessRef.current = access;
  }, [access]);
  const commit = useCallback((next: LocatorState) => {
    current.current = next;
    setState(next);
  }, []);
  const place = useCallback((pin: LocatorStep["pin"]) => {
    if (pin === "clear") accessRef.current.setPoint(null);
    else if (pin !== "keep") accessRef.current.setPoint(pin);
  }, []);
  // A busca move o marcador: ela ainda não o viu
  const apply = useCallback(
    ({ state: next, pin }: LocatorStep) => {
      if (pin !== "keep") unseen.pinMoved(accessRef.current.getPoint(), performance.now());
      place(pin);
      commit(next);
    },
    [commit, unseen, place],
  );
  return { state, current, accessRef, commit, apply, place, hold, unseen };
}

type LocatorCore = ReturnType<typeof useLocatorState>;

/** A resposta da busca vira marcador e frase (e, se for o caso, o Tipo do mapa). */
function answer(core: LocatorCore, runner: AddressSearch | null, result: GeocodeResult | null, query: StreetQuery) {
  const pin = core.accessRef.current.getPoint();
  if (!result) {
    core.apply(afterSearch(core.current.current, null, pin, streetKeyOf(query.streetType, query.streetName)));
    return;
  }
  const { effective, adopted, street } = describe(result, query, core.accessRef.current.adoptStreetType);
  // Tipo corrigido: o endereço novo do formulário já tem resposta
  if (adopted) runner?.remember(effective, { ...result, withoutType: false });
  const streetKey = streetKeyOf(effective.streetType, effective.streetName);
  const found: Found = { point: result.point, precision: result.precision, street, similar: !result.sameName, streetKey };
  core.apply(afterSearch(core.current.current, found, pin, streetKey));
}

/** A fila da busca, criada uma vez e parada quando a gaveta fecha. */
function useSearchRunner(core: LocatorCore, initial: StreetQuery | null): AddressSearch {
  const runnerRef = useRef<AddressSearch | null>(null);
  if (runnerRef.current === null) {
    // Tudo pela fila do toque (searchHold.ts): nada muda debaixo do dedo
    const events = holdSearchEvents(core.hold, (query) => runnerRef.current?.isCurrent(query) ?? false, {
      started: () => core.commit(startSearch(core.current.current)),
      cancelled: () => core.commit(cancelSearch(core.current.current)),
      answered: (result, query) => answer(core, runnerRef.current, result, query),
      failed: (query) => {
        const pin = core.accessRef.current.getPoint();
        core.apply(searchFailed(core.current.current, pin, streetKeyOf(query.streetType, query.streetName)));
      },
    });
    runnerRef.current = createAddressSearch(forwardGeocode, events, initial);
  }
  const runner = runnerRef.current;
  // A gaveta fechou: nada de resposta chegando depois (e quem esperava para salvar desiste)
  useEffect(() => {
    runner.start();
    return () => runner.stop();
  }, [runner]);
  return runner;
}

/**
 * Liga o endereço ao marcador: a fila da busca (addressSearch.ts), as regras
 * de quem move o marcador (addressLocator.ts) e o endereço do ponto do GPS.
 */
export function useAddressLocator({ hasSavedPoint, initial, access }: LocatorOptions): AddressLocator {
  const core = useLocatorState(hasSavedPoint, access);
  const runner = useSearchRunner(core, hasSavedPoint ? initial : null);
  const reverse = usePointAddress();
  const { accessRef, commit, place, current, hold, unseen } = core;
  const handPlacements = useRef(0);
  const getPoint = () => accessRef.current.getPoint();
  const seenNow = () => unseen.snapshot(getPoint(), performance.now());
  const changedSince = (seen: SeenPin) => unseen.changedSince(seen, getPoint());
  const placedByHer = () => {
    unseen.placedByHer();
    handPlacements.current += 1;
  };

  const settle = async (query: StreetQuery, seen?: SeenPin, options: SettleOptions = {}): Promise<SettleOutcome> => {
    const searchCanMove = () => options.waitForSearch === true || canAutoMove(current.current.source);
    const outcome = await waitForSave({ runner, hold, seenNow, changedSince, searchCanMove }, query, seen);
    // Seguiu sem parar: o "toque de novo" de uma parada anterior não vale mais
    if (outcome === "ready") commit(confirmed(current.current));
    if (outcome !== "moved") return outcome;
    // A parada mostra o marcador e os campos: o próximo Salvar (depois do tempo de olhar) não para de novo
    unseen.shown();
    commit(askToConfirm(current.current));
    return outcome;
  };

  return {
    state: core.state,
    current: () => current.current,
    search: runner.search,
    settle,
    placeByHand: (point) => {
      placedByHer();
      accessRef.current.setPoint(point);
      commit(placedByHand(point));
    },
    placeByGps: (point, accuracy) => {
      unseen.pinMoved(getPoint(), performance.now());
      accessRef.current.setPoint(point);
      commit(placedByGps(accuracy));
    },
    // O clique dela no "Levar o marcador…": o marcador vai aonde ela pediu
    acceptOffer: () => {
      const { state: next, pin } = accept(current.current);
      placedByHer();
      place(pin);
      commit(next);
    },
    reverse,
    markSearched: (query) => runner.remember(query),
    filledByGps: (streetKey = null) => {
      unseen.filled(performance.now());
      commit(filledByGps(current.current, streetKey));
    },
    pinOnStreet: (streetKey) => commit(pinOnStreet(current.current, streetKey)),
    askToConfirm: () => commit(askToConfirm(current.current)),
    hold,
    seenNow,
    handPlacements: () => handPlacements.current,
  };
}

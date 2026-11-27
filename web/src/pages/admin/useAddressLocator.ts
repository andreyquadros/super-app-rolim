import { useCallback, useEffect, useRef, useState } from "react";
import { forwardGeocode, reverseGeocode, type GeocodeResult, type StreetQuery } from "@/data/geocoding";
import { splitTypedStreet } from "@/domain/addressLine";
import type { StreetType } from "@/domain/catalog";
import type { LatLng } from "@/domain/geo";
import type { Address } from "@/domain/types";
import {
  acceptOffer as accept,
  afterSearch,
  askToConfirm,
  cancelSearch,
  canAutoMove,
  filledByGps,
  initialLocator,
  placedByGps,
  pinChangedUnseen,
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

/**
 * O fim da espera do Salvar: "ready" (pode gravar), "moved" (a busca ou o GPS
 * pôs ou levou o marcador agora: a pessoa confere antes) ou "closed" (a gaveta fechou).
 */
export type SettleOutcome = "ready" | "moved" | "closed";

/** O marcador que a pessoa via quando apertou o Salvar (antes de o campo sair de foco) */
export interface SeenPin {
  point: LatLng | null;
}

export interface AddressLocator {
  state: LocatorState;
  /** Procura o endereço (só se mudou desde a última busca; nunca a cada tecla) */
  search: (query: StreetQuery) => void;
  /**
   * Antes de salvar: procura se mudou e espera a resposta, quando ela pode mover
   * o marcador. `seen`: o marcador no toque do Salvar (sem ele, o de agora).
   */
  settle: (query: StreetQuery, seen?: SeenPin) => Promise<SettleOutcome>;
  /** Toque, arraste ou Enter no mapa */
  placeByHand: (point: LatLng) => void;
  placeByGps: (point: LatLng, accuracy: number | null) => void;
  acceptOffer: () => void;
  /** Endereço do ponto (falha ou gaveta fechada = null, nunca bloqueia) */
  reverse: (point: LatLng) => Promise<Partial<Address> | null>;
  /** O endereço já corresponde ao marcador (veio do GPS): não precisa procurar */
  markSearched: (query: StreetQuery) => void;
  /** O endereço do ponto do GPS entrou nos campos */
  filledByGps: () => void;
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
  const current = useRef(state);
  const accessRef = useRef(access);
  useEffect(() => {
    accessRef.current = access;
  }, [access]);
  const commit = useCallback((next: LocatorState) => {
    current.current = next;
    setState(next);
  }, []);
  const apply = useCallback(
    ({ state: next, pin }: LocatorStep) => {
      if (pin === "clear") accessRef.current.setPoint(null);
      else if (pin !== "keep") accessRef.current.setPoint(pin);
      commit(next);
    },
    [commit],
  );
  return { state, current, accessRef, commit, apply };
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
    runnerRef.current = createAddressSearch(
      forwardGeocode,
      {
        started: () => core.commit(startSearch(core.current.current)),
        cancelled: () => core.commit(cancelSearch(core.current.current)),
        answered: (result, query) => answer(core, runnerRef.current, result, query),
        failed: (query) => {
          const pin = core.accessRef.current.getPoint();
          core.apply(searchFailed(core.current.current, pin, streetKeyOf(query.streetType, query.streetName)));
        },
      },
      initial,
    );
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
  const { accessRef, commit, apply, current } = core;

  const settle = async (query: StreetQuery, seen?: SeenPin): Promise<SettleOutcome> => {
    // A resposta guardada da busca chega na hora em que o campo sai de foco, antes daqui:
    // o marcador de antes é o do toque no Salvar
    const before = seen ? seen.point : accessRef.current.getPoint();
    runner.search(query);
    // Marcador da pessoa: a busca não o move, nada a esperar
    if (canAutoMove(current.current.source) && !(await runner.settle())) return "closed";
    if (!pinChangedUnseen(before, accessRef.current.getPoint(), current.current.source)) return "ready";
    commit(askToConfirm(current.current));
    return "moved";
  };

  return {
    state: core.state,
    search: runner.search,
    settle,
    placeByHand: (point) => {
      accessRef.current.setPoint(point);
      commit(placedByHand(point));
    },
    placeByGps: (point, accuracy) => {
      accessRef.current.setPoint(point);
      commit(placedByGps(accuracy));
    },
    acceptOffer: () => apply(accept(current.current)),
    reverse,
    markSearched: (query) => runner.remember(query),
    filledByGps: () => commit(filledByGps(current.current)),
  };
}

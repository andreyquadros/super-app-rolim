// Quem pôs o marcador e o que a linha do mapa diz. Regra principal: a busca
// pelo endereço só move o marcador que ela mesma pôs (ou que ninguém pôs).
// Marcador posto à mão, pelo GPS ou salvo fica onde está: a busca só oferece
// "Levar o marcador para este endereço". As frases ficam em mapStatusText.ts.
import type { GeocodePrecision } from "@/data/geocoding";
import { distanceMeters, isInsideMunicipality, type LatLng } from "@/domain/geo";

/** Distância em que o endereço achado já "confere" com o marcador */
export const NEAR_METERS = 30;
/** Acima disso o GPS pede para conferir o marcador */
export const GPS_ACCURACY_WARN_METERS = 100;
/** Acima disso o ponto não serve (localização pela internet, sem GPS) */
export const GPS_UNUSABLE_METERS = 2000;

export type PinSource = "none" | "search" | "manual" | "gps" | "saved";

export interface Found {
  point: LatLng;
  precision: GeocodePrecision;
  /** "Avenida Curitiba" (para a linha do mapa); com `similar`, o nome que o mapa achou */
  street: string;
  /** O mapa achou um nome parecido, não o digitado ("Norte" → "Avenida Norte Sul") */
  similar: boolean;
  /** Rua procurada, em minúsculas: diz se o marcador ainda é da rua do formulário */
  streetKey: string;
}

/** O marcador depois de não achar ou falhar: não havia, ficou, ou saiu (era da rua anterior) */
export type PinAfterMiss = "none" | "kept" | "cleared";

type SettledKind =
  | { kind: "empty" }
  | { kind: "saved" }
  | { kind: "found"; precision: GeocodePrecision; street: string; similar: boolean }
  | { kind: "kept"; source: PinSource; similarTo: string | null }
  | { kind: "matches" }
  /** A rua achada é a do próprio marcador (o meio dela não serve de ponto) */
  | { kind: "on-street" }
  | { kind: "not-found"; pin: PinAfterMiss }
  | { kind: "failed"; pin: PinAfterMiss }
  | { kind: "manual" }
  /** Toque ou arraste fora do município */
  | { kind: "outside" }
  /** `filled`: o endereço do ponto entrou nos campos vazios */
  | { kind: "gps"; accuracy: number | null; filled?: boolean };

/** `confirm`: o marcador chegou enquanto o Salvar esperava (a pessoa confere e salva de novo) */
export type SettledStatus = SettledKind & { confirm?: boolean };

/** "searching" guarda a frase de antes, para voltar a ela se a busca for cancelada */
export type LocatorStatus = SettledStatus | { kind: "searching"; previous: SettledStatus };

export interface LocatorState {
  source: PinSource;
  status: LocatorStatus;
  /** Endereço achado para onde o marcador pode ir (botão "Levar o marcador…") */
  offer: Found | null;
  /** Rua da busca que pôs o marcador (só com source "search") */
  pinStreet: string | null;
}

export interface LocatorStep {
  state: LocatorState;
  /** Para onde levar o marcador, ou tirá-lo ("clear"), ou deixá-lo ("keep") */
  pin: LatLng | "keep" | "clear";
}

const keep = (state: LocatorState): LocatorStep => ({ state, pin: "keep" });

export function initialLocator(hasSavedPoint: boolean): LocatorState {
  return hasSavedPoint
    ? { source: "saved", status: { kind: "saved" }, offer: null, pinStreet: null }
    : { source: "none", status: { kind: "empty" }, offer: null, pinStreet: null };
}

/** A busca pode mover o marcador? Só se ninguém o pôs ou se foi ela mesma. */
export function canAutoMove(source: PinSource): boolean {
  return source === "none" || source === "search";
}

const settled = (status: LocatorStatus): SettledStatus => (status.kind === "searching" ? status.previous : status);

/** A oferta anterior fica enquanto procura: o toque nela não se perde se o campo sair de foco. */
export function startSearch(state: LocatorState): LocatorState {
  return { ...state, status: { kind: "searching", previous: settled(state.status) } };
}

/** Busca cancelada (o logradouro ficou vazio): volta à frase de antes. */
export function cancelSearch(state: LocatorState): LocatorState {
  return { ...state, status: settled(state.status) };
}

function afterMiss(state: LocatorState, kind: "not-found" | "failed", pin: LatLng | null, streetKey: string): LocatorStep {
  if (!pin) return keep({ ...state, status: { kind, pin: "none" }, offer: null });
  // O marcador que a busca pôs é de outra rua: deixá-lo salvaria o ponto errado
  if (state.source === "search" && state.pinStreet !== streetKey) {
    return { state: { source: "none", status: { kind, pin: "cleared" }, offer: null, pinStreet: null }, pin: "clear" };
  }
  return keep({ ...state, status: { kind, pin: "kept" }, offer: null });
}

const foundStatus = ({ precision, street, similar }: Found): SettledStatus => ({ kind: "found", precision, street, similar });

export function afterSearch(state: LocatorState, found: Found | null, pin: LatLng | null, streetKey: string): LocatorStep {
  if (!found) return afterMiss(state, "not-found", pin, streetKey);
  if (canAutoMove(state.source) || !pin) {
    return { state: { source: "search", status: foundStatus(found), offer: null, pinStreet: found.streetKey }, pin: found.point };
  }
  if (distanceMeters(pin, found.point) <= NEAR_METERS) return keep({ ...state, status: { kind: "matches" }, offer: null });
  // Só o meio da rua do próprio ponto (o endereço que o GPS ou o toque preencheu): levar o
  // marcador para lá só piora. A porta achada (com o número) continua sendo oferecida.
  if (found.precision === "street" && state.pinStreet !== null && state.pinStreet === found.streetKey) {
    return keep({ ...state, status: { kind: "on-street" }, offer: null });
  }
  const status = { kind: "kept", source: state.source, similarTo: found.similar ? found.street : null } as const;
  return keep({ ...state, status, offer: found });
}

export function searchFailed(state: LocatorState, pin: LatLng | null, streetKey: string): LocatorStep {
  return afterMiss(state, "failed", pin, streetKey);
}

export function acceptOffer(state: LocatorState): LocatorStep {
  if (!state.offer) return keep(state);
  const { point, streetKey } = state.offer;
  return { state: { source: "search", status: foundStatus(state.offer), offer: null, pinStreet: streetKey }, pin: point };
}

export function placedByHand(point: LatLng): LocatorState {
  const status = isInsideMunicipality(point) ? ({ kind: "manual" } as const) : ({ kind: "outside" } as const);
  return { source: "manual", status, offer: null, pinStreet: null };
}

export function placedByGps(accuracy: number | null): LocatorState {
  return { source: "gps", status: { kind: "gps", accuracy }, offer: null, pinStreet: null };
}

/**
 * O endereço do ponto do GPS preencheu campos: a linha pede para conferir.
 * `streetKey`: a rua que entrou (o marcador está nela).
 */
export function filledByGps(state: LocatorState, streetKey: string | null = null): LocatorState {
  const onStreet = pinOnStreet(state, streetKey);
  return onStreet.status.kind === "gps" ? { ...onStreet, status: { ...onStreet.status, filled: true } } : onStreet;
}

/**
 * O endereço do ponto (GPS ou toque) trouxe a rua: o marcador está nela. Uma
 * busca dessa mesma rua depois (ela completou o número) não oferece levá-lo.
 */
export function pinOnStreet(state: LocatorState, streetKey: string | null): LocatorState {
  if (streetKey === null || (state.source !== "gps" && state.source !== "manual")) return state;
  return { ...state, pinStreet: streetKey };
}

/** Menos que isso é o mesmo ponto (~10 cm) */
const SAME_POINT = 1e-6;

/**
 * O marcador mudou desde o toque no Salvar: a busca o pôs ou levou, ou o GPS
 * respondeu nesse meio-tempo (ela ainda não viu o ponto), ou ela mesma tocou
 * ou arrastou durante a espera. Aí o Salvar para e pede para conferir: a
 * gaveta não fecha logo depois de um toque no mapa, e a resposta que entrou em
 * seguida ("Levar o marcador…") fica à vista. Marcador tirado (a rua mudou e
 * não foi achada): o Salvar pede o ponto, não a conferência.
 */
export function pinChangedSince(before: LatLng | null, after: LatLng | null): boolean {
  if (after === null) return false;
  return before === null || Math.abs(before.lat - after.lat) > SAME_POINT || Math.abs(before.lng - after.lng) > SAME_POINT;
}

/** Ela conferiu (o botão seguiu sem parar): a linha deixa de pedir para tocar de novo. */
export function confirmed(state: LocatorState): LocatorState {
  const { status } = state;
  if (status.kind === "searching" || !status.confirm) return state;
  return { ...state, status: { ...status, confirm: false } };
}

/** A linha do mapa diz o que aconteceu com o marcador e pede para conferir e salvar de novo. */
export function askToConfirm(state: LocatorState): LocatorState {
  const status = settled(state.status);
  return status.kind === "empty" ? state : { ...state, status: { ...status, confirm: true } };
}

/**
 * O ponto do GPS é bom para preencher o endereço? Acima de 100 m, não: a rua
 * de um ponto a 250 m pode ser a do quarteirão ao lado (o marcador ainda vale).
 */
export function isPreciseFix(accuracy: number | null): boolean {
  return accuracy === null || accuracy <= GPS_ACCURACY_WARN_METERS;
}

/** "Avenida Curitiba" para a linha do mapa (o tipo "Outro" fica de fora). */
export function streetLabel(streetType: string, streetName: string): string {
  const type = streetType.trim() === "Outro" ? "" : streetType.trim();
  return [type, streetName.trim().replace(/\s+/g, " ")].filter(Boolean).join(" ");
}

/** Chave da rua (sem o número): "avenida curitiba" */
export function streetKeyOf(streetType: string, streetName: string): string {
  return streetLabel(streetType, streetName).toLocaleLowerCase("pt-BR");
}

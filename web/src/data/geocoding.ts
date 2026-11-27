import { CITY_BOUNDARY, CITY_NAME, STATE_NAME } from "@/config/city";
import { MAX_NUMBER_LENGTH, splitTypedStreet } from "@/domain/streetPrefix";
import { splitStreet } from "@/domain/catalog";
import { isInsideMunicipality, type LatLng } from "@/domain/geo";
import type { Address } from "@/domain/types";
import { createRateLimiter, fetchJson } from "@/lib/http";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/reverse";
const SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const SEARCH_TIMEOUT_MS = 8000;
// Regra de uso do Nominatim: no máximo um pedido por segundo (vale para o app todo)
const nominatimTurn = createRateLimiter(1000);
// Tetos para texto que vem de fora (os mesmos campos do formulário de endereço)
const MAX_ROAD = 160;
const MAX_NEIGHBORHOOD = 120;

const normalize = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

/** Texto de fora: só string, sem caracteres de controle, aparado e com teto. */
function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
  return text || null;
}

/**
 * Converte a resposta do OpenStreetMap em campos do formulário (dado de fora:
 * só texto é aceito). Em Rolim de Moura o OSM costuma não ter bairros e
 * devolve o nome da cidade como "distrito": nesse caso o bairro fica para o
 * cidadão digitar.
 */
export function addressFromNominatim(a: unknown, cityName: string = CITY_NAME): Partial<Address> {
  if (typeof a !== "object" || a === null) return {};
  const raw = a as Record<string, unknown>;
  const road = cleanText(raw.road, MAX_ROAD) ?? cleanText(raw.pedestrian, MAX_ROAD) ?? cleanText(raw.footway, MAX_ROAD);
  const number = cleanText(raw.house_number, MAX_NUMBER_LENGTH);
  const candidates = [raw.suburb, raw.neighbourhood, raw.quarter, raw.city_district].map((v) => cleanText(v, MAX_NEIGHBORHOOD));
  const neighborhood = candidates.find((v) => v && normalize(v) !== normalize(cityName));
  return {
    ...(road ? splitStreet(road) : {}),
    ...(number ? { number } : {}),
    ...(neighborhood ? { neighborhood } : {}),
  };
}

/**
 * Endereço aproximado do ponto marcado (OpenStreetMap/Nominatim, gratuito).
 * Falhas não bloqueiam: o cidadão sempre pode digitar o endereço.
 */
export async function reverseGeocode(point: LatLng, signal?: AbortSignal): Promise<Partial<Address>> {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(point.lat),
    lon: String(point.lng),
    zoom: "18",
    addressdetails: "1",
    "accept-language": "pt-BR",
  });
  await nominatimTurn.wait(signal);
  const response = await fetch(`${NOMINATIM_URL}?${params}`, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Geocodificação indisponível (${response.status})`);
  const body: unknown = await response.json();
  return typeof body === "object" && body !== null ? addressFromNominatim((body as { address?: unknown }).address) : {};
}

// ---------- Endereço → ponto (busca estruturada) ----------

export interface StreetQuery {
  streetType: string;
  streetName: string;
  number?: string | null;
}

/** "address": achou a porta com esse número; "street": só a rua (o meio dela). */
export type GeocodePrecision = "address" | "street";

export interface GeocodeResult {
  point: LatLng;
  precision: GeocodePrecision;
  /** Nome da rua no mapa ("Avenida Curitiba"), quando veio na resposta */
  road: string | null;
  /** Achada só sem o tipo: a pessoa deixou "Rua" e o mapa diz "Avenida" */
  withoutType: boolean;
  /**
   * O nome no mapa é o digitado ("Curitiba" e "Avenida Curitiba"). false
   * quando o mapa achou um nome parecido ("Norte" → "Avenida Norte Sul").
   */
  sameName: boolean;
}

const MIN_STREET_NAME = 2;
/** Ruas (26–27) e portas (30) têm place_rank alto; cidade e bairro, baixo */
const MIN_PLACE_RANK = 25;

/** Só o número de porta de verdade ("4447", "12-B", "100 A"; de "4447 apto 2", o 4447); "S/N", "Lote 5" e "km 5" ficam de fora */
const doorNumber = (number?: string | null) => /^\d[\w./-]*(?:\s[a-z](?!\S))?/i.exec(number?.trim() ?? "")?.[0] ?? "";

const typeOf = (streetType: string) => (streetType.trim() === "Outro" ? "" : streetType.trim());

const bareName = (v: string) => splitTypedStreet(v)?.streetName ?? v;
/** Palavras só com letras e números, sem acento: "Norte-Sul" e "norte sul" conferem */
const wordsOf = (v: string) => normalize(v).split(/[^a-z0-9]+/).filter(Boolean);

/** O que marca o número ("nº", "n.", "número", "S/N"), em palavras sem acento */
const NUMBER_MARKERS: ReadonlySet<string> = new Set(["n", "no", "num", "numero", "s", "sn"]);
/** Sobra do número no nome digitado: algarismos ou marca de número */
const isNumberLeftover = (word: string) => /^\d+$/.test(word) || NUMBER_MARKERS.has(word);

/**
 * A rua do mapa e a digitada, sem o tipo: "same" ("Avenida Curitiba" e
 * "Curitiba"), "similar" (todas as palavras digitadas estão no nome do mapa:
 * "Norte" → "Avenida Norte Sul") ou "other" (outra rua). O número que sobrou no
 * nome digitado ("Curitiba 4447", "Curitiba nº 4447", "Curitiba S/N") não conta,
 * a não ser que seja parte do nome do mapa ("25 de Agosto").
 */
export function compareStreetNames(road: string, typedName: string): "same" | "similar" | "other" {
  const found = wordsOf(bareName(road));
  const inRoad = new Set(found);
  const typed = wordsOf(bareName(typedName)).filter((word) => !isNumberLeftover(word) || inRoad.has(word));
  if (typed.join("") === found.join("")) return "same";
  return typed.length > 0 && typed.every((word) => inRoad.has(word)) ? "similar" : "other";
}

/**
 * Texto da rua como o Nominatim espera: "4447 Avenida Curitiba". Sem S/N e
 * sem o tipo "Outro". null enquanto o logradouro não basta para procurar.
 */
export function streetSearchText({ streetType, streetName, number }: StreetQuery): string | null {
  const name = streetName.trim().replace(/\s+/g, " ");
  if (name.length < MIN_STREET_NAME) return null;
  return [doorNumber(number), typeOf(streetType), name].filter(Boolean).join(" ");
}

/** Retângulo do município (viewbox do Nominatim: oeste,norte,leste,sul). */
function cityViewbox(): string {
  const lngs = CITY_BOUNDARY.map(([lng]) => lng);
  const lats = CITY_BOUNDARY.map(([, lat]) => lat);
  return [Math.min(...lngs), Math.max(...lats), Math.max(...lngs), Math.min(...lats)].join(",");
}

export function forwardSearchParams(query: StreetQuery): URLSearchParams {
  return new URLSearchParams({
    street: streetSearchText(query) ?? "",
    city: CITY_NAME,
    state: STATE_NAME,
    country: "Brasil",
    countrycodes: "br",
    format: "jsonv2",
    addressdetails: "1",
    limit: "1",
    "accept-language": "pt-BR",
    viewbox: cityViewbox(),
    bounded: "1",
  });
}

const sameNumber = (a: string, b: string) => a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();

/** Ponto do primeiro resultado, só se for número de verdade e dentro do município. */
function resultPoint(item: Record<string, unknown>): LatLng | null {
  const isCoord = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).trim() !== "";
  if (!isCoord(item.lat) || !isCoord(item.lon)) return null;
  const point = { lat: Number(item.lat), lng: Number(item.lon) };
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  return isInsideMunicipality(point) ? point : null;
}

/**
 * Confere a resposta da busca (dado de fora). Ponto fora do município ou
 * resultado que não é rua nem porta (a cidade inteira, um bairro) = não achou.
 * Na busca sem o tipo (`withoutType`), só vale uma rua (highway) com nome.
 */
export function parseSearchResult(body: unknown, query: Pick<StreetQuery, "streetName" | "number">, withoutType = false): GeocodeResult | null {
  const first: unknown = Array.isArray(body) ? body[0] : null;
  if (typeof first !== "object" || first === null) return null;
  const item = first as Record<string, unknown>;
  const point = resultPoint(item);
  if (!point) return null;

  const address = typeof item.address === "object" && item.address !== null ? (item.address as Record<string, unknown>) : {};
  const road = cleanText(address.road, MAX_ROAD) ?? cleanText(item.name, MAX_ROAD);
  const door = doorNumber(query.number);
  const foundDoor = typeof address.house_number === "string" ? address.house_number : "";
  const atDoor = door !== "" && foundDoor !== "" && sameNumber(door, foundDoor);
  const rank = typeof item.place_rank === "number" ? item.place_rank : 0;
  const isHighway = item.category === "highway";
  if (!atDoor && !isHighway && rank < MIN_PLACE_RANK) return null;
  if (withoutType && (road === null || (!isHighway && !atDoor))) return null;
  // Sem o nome na resposta não dá para comparar: a busca estruturada já foi pela rua digitada
  const names = road === null ? "same" : compareStreetNames(road, query.streetName);
  if (names === "other") return null;
  return { point, precision: atDoor ? "address" : "street", road, withoutType, sameName: names === "same" };
}

async function searchOnce(query: StreetQuery, signal: AbortSignal | undefined, withoutType = false): Promise<GeocodeResult | null> {
  await nominatimTurn.wait(signal);
  const body = await fetchJson(`${SEARCH_URL}?${forwardSearchParams(withoutType ? { ...query, streetType: "" } : query)}`, {
    signal,
    timeoutMs: SEARCH_TIMEOUT_MS,
  });
  return parseSearchResult(body, query, withoutType);
}

/**
 * Ponto do endereço digitado (OpenStreetMap/Nominatim). Em Rolim de Moura o
 * OSM tem as ruas, mas quase nunca os números: o normal é achar o meio da rua.
 * Sem resultado com o tipo ("Rua Curitiba"), tenta uma vez só com o nome
 * ("Curitiba"): o tipo é o que mais sai errado (fica o "Rua" de saída).
 * Rejeita em falha de rede; null quando não acha.
 */
export async function forwardGeocode(query: StreetQuery, signal?: AbortSignal): Promise<GeocodeResult | null> {
  if (!streetSearchText(query)) return null;
  const typed = await searchOnce(query, signal);
  if (typed || !typeOf(query.streetType)) return typed;
  return searchOnce(query, signal, true);
}

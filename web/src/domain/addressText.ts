// Pedaços de um endereço escrito em uma linha: tipo da rua, número, bairro,
// cidade e CEP. Base de addressLine.ts (o endereço salvo e o colado inteiro).
import { CITY_NAME, STATE, STATE_NAME } from "@/config/city";
import type { StreetType } from "./catalog";
import { MAX_NUMBER_LENGTH, splitTypedStreet } from "./streetPrefix";

export { MAX_NUMBER_LENGTH, splitTypedStreet } from "./streetPrefix";

export interface Pieces {
  street: string;
  number: string;
  neighborhood: string;
}

const plain = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Espaços simples, sem vírgula repetida nem separador sobrando nas pontas. */
export const tidy = (v: string) =>
  v
    .replace(/\s+/g, " ")
    .replace(/\s*,(?:\s*,)+/g, ",")
    .replace(/^[\s,;/–-]+|[\s,;/–-]+$/g, "");

/**
 * A rua sem o separador que sobrou antes do número ("Rua Corumbiara," "Av.
 * Curitiba;" "Curitiba."). O ponto de abreviação curta fica ("Av.", "Jr.").
 */
export const tidyStreet = (v: string) => tidy(v).replace(/(\p{L}{4,})\.$/u, "$1");

// ---------- Número ----------

/** Sem número: "S/N", "S/Nº", "s.n.", "Sem número" */
const NO_NUMBER = String.raw`s\.?\s*\/?\s*n\.?\s*[º°o]?\.?|sem\s+n[uú]mero`;
const NO_NUMBER_ONLY = new RegExp(String.raw`^(?:${NO_NUMBER})$`, "i");
/** Número de porta sem espaços ("1200", "12-B"), sem número ou quilômetro ("km 5") */
const DOOR = String.raw`(?:\d[\w./-]*|${NO_NUMBER}|km\s?\d[\d.,]*)`;
/** "nº", "n.", "no", "num.", "número" antes do número */
const NUMBER_WORD = String.raw`(?:n[º°o]?|num|n[uú]mero)\.?\s*`;
/** O "nº" de "nº 100" fica de fora do número */
const NUMBER_SIGN = String.raw`(?:${NUMBER_WORD}(?=\d))?`;
const STREET_NUMBER = new RegExp(String.raw`^(.*\S),\s*${NUMBER_SIGN}(${DOOR})$`, "i");
// Formatos livres: "Rua X, 100 - Centro", "Rua X, 100, Centro", "Av. X - Centro", "Av. X, Centro"
const NUMBER_AND_DISTRICT = new RegExp(String.raw`^(.*?\S),\s*${NUMBER_SIGN}(${DOOR})\s*[-–,]\s*(\S.*)$`, "i");
const DASH_DISTRICT = /^(.*?\S)\s[-–]\s*(\S.*)$/;
const COMMA_DISTRICT = /^([^,]*\S),\s*([^,\d]*\S)$/;
/** A rua e o que vem depois da primeira vírgula ("Rua X, 4589 Centro") */
const FIRST_COMMA = /^([^,]*\S)\s*,\s*(\S.*)$/;

/**
 * O que o campo Número devolve no texto salvo. Com bairro depois (" · "), o
 * número é tudo até ele ("Fundos", "Casa 2"). Sem bairro, "Rua X, Centro" é
 * o bairro do texto livre antigo: só vale número com algarismo, S/N ou uma letra.
 */
export function isNumberText(text: string, hasDistrict: boolean): boolean {
  if (text.length > MAX_NUMBER_LENGTH || /,\s/.test(text)) return false;
  if (hasDistrict) return true;
  if (/\s[-–]\s/.test(text)) return false;
  return /\d/.test(text) || NO_NUMBER_ONLY.test(text) || /^\p{L}$/u.test(text);
}

/** Rua com número no texto livre: só números sem espaço ("Rua X, 100"). */
function readStreetNumber(line: string): Pieces {
  const match = STREET_NUMBER.exec(line);
  return match ? { street: match[1], number: match[2], neighborhood: "" } : { street: line, number: "", neighborhood: "" };
}

// ---------- Número no começo de um pedaço ("4447 - Centro", "4447 Centro", "nº 4447") ----------

/** Número de porta: "4447", "1200A", "12-B" */
const DOOR_NUMBER = String.raw`\d{1,6}(?:[a-z]|-[a-z0-9]{1,3})?`;
/** "S/N", "s/nº", "s.n.", "SN", "sem número" (sem espaço no meio: "Rua S N" não é isso) */
const NO_NUMBER_TOKEN = String.raw`s\/n[º°o]?\.?|s\.n\.?|sn|sem\s+n[uú]mero`;
const DOOR_FIRST = new RegExp(String.raw`^(?:${NUMBER_WORD}(?=\d))?(${DOOR_NUMBER}|${NO_NUMBER_TOKEN})(?:(\s*[-–,]\s*|\s+)(\S.*))?$`, "i");
/** Complemento que fica no Número: "apto 2", "sala 3", "casa B", "fundos", ou só uma letra ("12 B") */
const COMPLEMENT = /^(?:(?:apto?|apt|sala|sl|casa|bloco|bl|loja|lj|lote|lt|quadra|qd|fundos|frente)\.?(?:\s*\S+)?|\p{L})$/iu;
/** Bairro depois do número sem traço nem vírgula: só palavras ("4447 Centro"), e não "10 de Abril" */
const PLAIN_DISTRICT = /^(?!(?:de|da|do|das|dos|e)\s)[\p{L}][\p{L}\s.'’]*$/iu;

type Door = Omit<Pieces, "street">;

/**
 * O pedaço começa com o número da porta? O que vem depois é o bairro ("4447 -
 * Centro", "4447 Centro") ou o complemento, que fica no número ("4447 apto 2").
 * "10 de Abril" não é número + bairro: é o nome inteiro (PLAIN_DISTRICT).
 */
export function readDoorFirst(text: string): Door | null {
  const match = DOOR_FIRST.exec(text.trim());
  if (!match) return null;
  const [, door, separator = "", tail] = match;
  if (!tail) return { number: door, neighborhood: "" };
  const marked = /[-–,]/.test(separator);
  if (!marked && COMPLEMENT.test(tail)) {
    const number = `${door} ${tail}`;
    return number.length <= MAX_NUMBER_LENGTH ? { number, neighborhood: "" } : null;
  }
  if (marked || PLAIN_DISTRICT.test(tail)) return { number: door, neighborhood: tail };
  return null;
}

/** Melhor palpite para endereço digitado livre: todo o texto fica em algum pedaço. */
export function readLegacy(line: string): Pieces {
  const full = NUMBER_AND_DISTRICT.exec(line);
  if (full) return { street: full[1], number: full[2], neighborhood: full[3] };
  const dash = DASH_DISTRICT.exec(line);
  if (dash) {
    const before = readStreetNumber(dash[1]);
    // "Av. Curitiba - 4447 - Centro", "- 4447 Centro": depois do traço vem o número, não o bairro
    const door = before.number ? null : readDoorFirst(dash[2]);
    return door ? { street: dash[1], ...door } : { ...before, neighborhood: dash[2] };
  }
  const rest = readStreetNumber(line);
  if (rest.number) return rest;
  // "Rua X, 4589 Centro", "Av. X, 4447 apto 2", "Av. X, S/N Centro": o número vem antes do bairro
  const afterComma = FIRST_COMMA.exec(line);
  const door = afterComma ? readDoorFirst(afterComma[2]) : null;
  if (afterComma && door) return { street: afterComma[1], ...door };
  const comma = COMMA_DISTRICT.exec(line);
  return comma ? { street: comma[1], number: "", neighborhood: comma[2] } : rest;
}

// ---------- Número no fim da rua, sem vírgula ("Av. Curitiba 4447") ----------

/** Tipos em que o número é parte do nome ("Linha 184", "Rodovia 010") */
const NUMBERED_TYPES: ReadonlySet<string> = new Set<StreetType>(["Linha", "Estrada", "Rodovia"]);
/** Palavras que pedem o número no nome ("BR 364", "Quadra 10", "Rua Projetada 3") */
const NAME_NEEDS_NUMBER = /(?:^|\s)(?:br|ro|km|lote|lt|quadra|qd|setor|etapa|fase|gleba|conjunto|bloco|bl|casa|apto?|sala|projetada|projetado)\.?$/i;

/**
 * O que sobra antes do número ainda é o nome da rua, e o número não faz parte
 * dele? Na Linha, Estrada e Rodovia o número é do nome (só "S/N" sai dele); nome
 * que sem o número não tem palavra ("Travessa 2", "Rua 10") ou que pede número
 * ("BR 364") também fica inteiro.
 */
function leavesName(head: string, hasType: boolean, numbered: boolean, number: string): boolean {
  const rest = hasType ? (splitTypedStreet(head)?.streetName ?? "") : head;
  // "S/N" nunca é do nome: basta sobrar um nome ("Linha 184 S/N", "Travessa 2 S/N")
  if (!/^\d/.test(number)) return rest.trim() !== "";
  return !numbered && /\p{L}/u.test(rest) && !NAME_NEEDS_NUMBER.test(rest);
}

/**
 * "Av. Curitiba 4447" → rua "Av. Curitiba" e número "4447". Também "nº 4447",
 * "n 4447", "S/N", o complemento ("4447 apto 2", no número) e o bairro depois
 * ("4447 Centro"). O número é o primeiro pedaço que serve, da esquerda: em "Rua
 * 7 de Setembro 100" o 7 é do nome. `streetType`: o Tipo do formulário, para a
 * rua escrita sem tipo na frente.
 */
export function splitTrailingDoor(street: string, streetType: string): Pieces | null {
  const text = street.trim().replace(/\s+/g, " ");
  const typed = splitTypedStreet(text);
  const numbered = NUMBERED_TYPES.has(typed?.streetType ?? streetType.trim());
  for (const space of text.matchAll(/ /g)) {
    const head = text.slice(0, space.index);
    const door = readDoorFirst(text.slice(space.index + 1));
    if (door && leavesName(head, typed !== null, numbered, door.number)) return { street: head, ...door };
  }
  return null;
}

// ---------- Cidade e CEP ----------

const escapeWords = (v: string) =>
  v
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(String.raw`\s+`);
/** Com e sem acento ("Rondônia", "Rondonia") */
const either = (v: string) => [...new Set([escapeWords(v), escapeWords(plain(v))])].join("|");
const STATE_WORDS = String.raw`(?:${STATE}|${either(STATE_NAME)})\b\.?`;
/** ", Rolim de Moura - RO", "- Rolim de Moura/RO, Brasil": só como pedaço separado (a "Av. Rolim de Moura" fica) */
const CITY_PIECE = new RegExp(
  String.raw`[,;–-]\s*(?:${either(CITY_NAME)})(?:\s*[-–/,]?\s*${STATE_WORDS})?(?:\s*[-–/,]?\s*Brasil)?\s*(?=$|[,;–-])`,
  "gi",
);
/**
 * A cidade no começo só com o estado logo depois ("Rolim de Moura - RO, 76940-000",
 * "Rolim de Moura/RO"): sem o estado, "Rolim de Moura" pode ser a avenida.
 */
const CITY_FIRST = new RegExp(
  String.raw`^\s*(?:${either(CITY_NAME)})\s*[-–/,]?\s*${STATE_WORDS}(?:\s*[-–/,]?\s*Brasil)?\s*(?=$|[,;–-])`,
  "i",
);
/** Só a cidade e/ou o estado ("Rolim de Moura", "rolim de moura ro", "RO") */
const CITY_ONLY = new RegExp(
  String.raw`^\s*(?:(?:${either(CITY_NAME)})(?:\s*[-–/,]?\s*${STATE_WORDS})?|${STATE_WORDS})(?:\s*[-–/,]?\s*Brasil)?\s*$`,
  "i",
);
const STATE_END = new RegExp(String.raw`\s*[,/–-]\s*${STATE_WORDS}\s*$`, "i");
const CEP_TEXT = /(?:\bCEP\s*:?\s*)?\b(\d{2})\.?(\d{3})-?(\d{3})\b/gi;

/**
 * Tira do texto os CEPs, a cidade e o estado (o cadastro já é da cidade e o
 * CEP não é salvo). Devolve os CEPs achados, só os 8 dígitos, na ordem.
 */
export function stripCityAndCep(text: string): { rest: string; ceps: string[] } {
  const ceps = [...text.matchAll(CEP_TEXT)].map((match) => `${match[1]}${match[2]}${match[3]}`);
  const cleaned = tidy(text.replace(CEP_TEXT, " "));
  const withoutCity = cleaned.replace(CITY_FIRST, "");
  // Só "Rolim de Moura - RO", sem CEP: fica como estava (pode ser a avenida escrita com o estado)
  const start = ceps.length > 0 || tidy(withoutCity) !== "" ? withoutCity : cleaned;
  const rest = start.replace(CITY_PIECE, "").replace(STATE_END, "");
  return { rest: tidy(rest), ceps };
}

/** O texto é só o nome da cidade e/ou do estado: não é rua. */
export function isCityOnly(text: string): boolean {
  return CITY_ONLY.test(text);
}

/**
 * O que foi escrito no campo do CEP é um endereço (e não um CEP com uma tecla
 * errada)? Precisa de uma palavra de verdade fora da cidade e do CEP ("Av.
 * Curitiba"), ou de letras num campo sem algarismo (quem começou a escrever
 * "Rua" no CEP). "7694O" (letra O no lugar do zero), "76940,000" e
 * "Rolim de Moura - RO, 76940-000" continuam sendo só o CEP.
 */
export function looksLikeAddress(text: string): boolean {
  const { rest } = stripCityAndCep(text);
  if (rest === "" || isCityOnly(rest)) return false;
  return /\p{L}{2,}/u.test(rest) || (/\p{L}/u.test(text) && !/\d/.test(text));
}

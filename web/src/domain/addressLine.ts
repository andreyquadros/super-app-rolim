// Endereço em uma linha ↔ campos do formulário de unidade. O banco guarda
// composeAddressLine(campos); parseAddressLine é o inverso, e readTypedAddress
// separa o endereço inteiro digitado ou colado no Logradouro.
// Fora de format.ts de propósito: só o painel usa, e format.ts está no pacote
// inicial do app (o JavaScript da primeira tela tem teto, scripts/check-bundle.mjs).
import { splitStreet, type StreetType } from "./catalog";
import { isNumberText, readLegacy, splitTrailingDoor, splitTypedStreet, stripCityAndCep, tidy, tidyStreet, type Pieces } from "./addressText";
import { formatAddressLine, type AddressParts } from "./format";

export { MAX_NUMBER_LENGTH, splitTypedStreet } from "./addressText";

type LineParts = Required<AddressParts> & { number: string };

export interface ParsedAddress {
  parts: LineParts;
  /** true quando composeAddressLine(parts) devolve exatamente o texto lido */
  exact: boolean;
}

/** O tipo "Outro" é a falta de tipo: fica fora do texto ("BR-364, Km 10 · Zona Rural"). */
export function composeAddressLine(parts: AddressParts): string {
  return formatAddressLine(parts.streetType.trim() === "Outro" ? { ...parts, streetType: "" } : parts);
}

/** O formato de composeAddressLine: "Tipo Logradouro, número · Bairro". */
function readFormatted(line: string): Pieces {
  const dot = line.indexOf(" · ");
  const streetPart = dot >= 0 ? line.slice(0, dot) : line;
  const neighborhood = dot >= 0 ? line.slice(dot + 3).trim() : "";
  // O logradouro do formato não tem vírgula: a primeira ", " separa o número
  const comma = streetPart.indexOf(", ");
  const number = comma > 0 ? streetPart.slice(comma + 2) : "";
  if (number && isNumberText(number, dot >= 0)) return { street: streetPart.slice(0, comma), number, neighborhood };
  return { street: streetPart, number: "", neighborhood };
}

/** Começa com um tipo ("Rua", "Av.", "AV", "Tv")? Sem tipo, o formulário usou "Outro". */
function hasTypePrefix(street: string): boolean {
  return splitTypedStreet(street) !== null || splitStreet(street).streetName !== street.trim().replace(/\s+/g, " ");
}

function readExact(line: string): LineParts | null {
  const { street, number, neighborhood } = readFormatted(line.trim());
  // Vírgula no logradouro é sinal de texto livre ("Rua X, 100 - Centro"), não do formato
  if (street.includes(",")) return null;
  const fields = hasTypePrefix(street) ? splitStreet(street) : { streetType: "Outro" as const, streetName: street };
  const parts = { ...fields, number, neighborhood };
  return composeAddressLine(parts) === line ? parts : null;
}

/** Texto livre (antes dos campos): o melhor palpite, sem cidade nem CEP (o cadastro já é da cidade). */
function readFree(line: string): LineParts {
  const text = line.trim();
  // Já no formato novo, só não sai igual (espaço sobrando, minúsculas)
  const pieces = text.includes(" · ") ? readFormatted(text) : readLegacy(stripCityAndCep(text).rest);
  const street = splitTypedStreet(pieces.street) ?? splitStreet(pieces.street);
  return { ...street, number: pieces.number, neighborhood: pieces.neighborhood };
}

/**
 * Inverso de composeAddressLine: "Avenida Norte Sul, 1200 · Centro" → campos.
 * Endereço salvo em texto livre (antes dos campos separados) sai no melhor
 * palpite, com exact = false: quem chama guarda o texto original.
 */
export function parseAddressLine(line: string): ParsedAddress {
  const exact = readExact(line);
  return exact ? { parts: exact, exact: true } : { parts: readFree(line), exact: false };
}

export interface TypedAddress {
  /** A rua como foi escrita, sem número, bairro, cidade nem CEP ("Av. Curitiba") */
  street: string;
  /** O tipo escrito na frente da rua, separado (Avenida + "Curitiba") */
  typed: { streetType: StreetType; streetName: string } | null;
  number: string;
  neighborhood: string;
  /** O primeiro CEP do texto (8 dígitos) */
  cep: string | null;
}

/** O formulário em volta do texto lido */
export interface TypedContext {
  /** Tipo escolhido (o número fica no nome da "Linha 184") */
  streetType: string;
  /** O Número já tem algo: o número no fim do nome fica onde está */
  hasNumber: boolean;
}

const NO_CONTEXT: TypedContext = { streetType: "", hasNumber: false };

/** Sinal de que há mais que a rua: vírgula ou traço depois de espaço ("4447 -Centro") */
const MORE_THAN_STREET = /,|\s[-–]/;

function readLine(text: string, context: TypedContext): { line: TypedAddress; split: boolean } {
  const { rest, ceps } = stripCityAndCep(text);
  const whole = ceps.length > 0 || rest !== tidy(text) || MORE_THAN_STREET.test(rest);
  const pieces = whole ? readLegacy(rest) : { street: rest, number: "", neighborhood: "" };
  // "Av. Curitiba 4447" ou "Av. Curitiba 4447 Centro": sem vírgula, o número também vai para o Número
  const door = pieces.number || context.hasNumber ? null : splitTrailingDoor(pieces.street, context.streetType);
  // Sem a pontuação que separava o número ("Rua Corumbiara," → "Corumbiara"), também no nome do tipo
  const street = tidyStreet(door?.street ?? pieces.street);
  const typed = splitTypedStreet(street);
  const neighborhood = pieces.neighborhood || (door?.neighborhood ?? "");
  const line = { street, typed, number: door?.number ?? pieces.number, neighborhood, cep: ceps[0] ?? null };
  return { line, split: whole || typed !== null || door !== null };
}

/**
 * Endereço inteiro escrito no Logradouro, como "78987-000, Av. Curitiba, 4447
 * -Centro, Rolim de Moura -RO, 76940-000" ou "Av. Curitiba 4447". null quando
 * o texto já é só a rua.
 */
export function readTypedAddress(text: string, context: TypedContext = NO_CONTEXT): TypedAddress | null {
  const { line, split } = readLine(text, context);
  return split ? line : null;
}

/** O mesmo, sempre com resposta: o texto todo é a rua quando não há o que separar. */
export function readAddressText(text: string, context: TypedContext = NO_CONTEXT): TypedAddress {
  return readLine(text, context).line;
}

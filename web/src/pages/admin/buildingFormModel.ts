// Dados do formulário de unidade e as regras do endereço. O banco guarda um
// só texto (`address`, 3 a 255 caracteres, firestore.rules); o formulário
// o divide em campos e o remonta com composeAddressLine (o tipo "Outro" fica de fora).
// Os outros limites do banco estão em buildingRules.ts.
import { CITY_NAME } from "@/config/city";
import type { BuildingInput } from "@/data/buildings";
import { composeAddressLine, parseAddressLine, type TypedAddress } from "@/domain/addressLine";
import { onlyDigits } from "@/domain/documents";
import { isDutyType } from "@/domain/duty";
import { isInsideMunicipality, type LatLng } from "@/domain/geo";
import type { BuildingType, PhoneType } from "@/domain/types";

/** Tamanho do endereço salvo (isStr(address, 3, 255) em validBuilding, firestore.rules) */
export const MIN_ADDRESS_LENGTH = 3;
export const MAX_ADDRESS_LENGTH = 255;
export const POINT_MISSING = "Marque no mapa onde fica a unidade";
export const POINT_OUTSIDE = `Este ponto fica fora de ${CITY_NAME}. Marque dentro da linha tracejada.`;

export interface AddressFields {
  streetType: string;
  streetName: string;
  number: string;
  neighborhood: string;
}

export interface BuildingValues extends AddressFields {
  name: string;
  type: BuildingType;
  point: LatLng | null;
  phones: Array<{ type: PhoneType; number: string }>;
  openingHours: string;
  ownerIds: string[];
  isOpen: boolean;
  isOnDuty: boolean;
  active: boolean;
}

export interface AddressStart {
  fields: AddressFields;
  /** Texto salvo da unidade (null ao criar) */
  saved: string | null;
  /** O texto salvo não sai igual dos campos (digitado livre, antes dos campos) */
  legacy: boolean;
}

const EMPTY_FIELDS: AddressFields = { streetType: "Rua", streetName: "", number: "", neighborhood: "" };

export function addressStart(saved: string | null | undefined): AddressStart {
  if (!saved?.trim()) return { fields: EMPTY_FIELDS, saved: null, legacy: false };
  const { parts, exact } = parseAddressLine(saved);
  return { fields: parts, saved, legacy: !exact };
}

const ADDRESS_KEYS = ["streetType", "streetName", "number", "neighborhood"] as const;

/** Os campos do endereço continuam como abriram? */
export function addressUntouched(start: AddressStart, values: AddressFields): boolean {
  return ADDRESS_KEYS.every((key) => values[key] === start.fields[key]);
}

/** O texto a salvar: o original, byte a byte, se ninguém mexeu nos campos. */
export function addressToSave(start: AddressStart, values: AddressFields): string {
  if (start.saved !== null && addressUntouched(start, values)) return start.saved;
  return composeAddressLine(values);
}

/**
 * Regra do Logradouro (o campo obrigatório do endereço) e do tamanho da linha
 * salva: com o tipo "Outro" fora do texto, "BR" sozinho daria 2 caracteres.
 */
export function streetNameError(start: AddressStart, values: AddressFields): string | null {
  if (start.saved !== null && addressUntouched(start, values)) return null;
  if (!values.streetName.trim()) return "Informe o logradouro";
  const length = composeAddressLine(values).trim().length;
  if (length < MIN_ADDRESS_LENGTH) return "Endereço curto demais: complete o logradouro.";
  if (length > MAX_ADDRESS_LENGTH) return `Endereço longo demais: use até ${MAX_ADDRESS_LENGTH} caracteres`;
  return null;
}

type Filled = Partial<AddressFields>;
/** O que um serviço de fora achou (dado de fora: só texto conta) */
type Suggested = { [K in keyof AddressFields]?: unknown };

const isBlank = (value: string) => value.trim() === "";
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * Campos que o CEP pode preencher: os vazios e os que ele mesmo preencheu
 * antes (a pessoa trocou de CEP). O tipo acompanha o logradouro.
 */
export function cepFill(values: AddressFields, previous: Filled, found: Suggested): Filled {
  const free = (key: keyof AddressFields) => isBlank(values[key]) || values[key] === previous[key];
  const streetFree = free("streetName");
  return Object.fromEntries(
    Object.entries(found).filter(([key, value]) => {
      const field = key as keyof AddressFields;
      return text(value) !== "" && (field === "streetType" ? streetFree : free(field));
    }),
  ) as Filled;
}

const sameName = (a: string, b: string) => {
  const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  return plain(a) === plain(b);
};

/**
 * Endereço do GPS: só nos campos vazios (nunca sobre o que a pessoa digitou).
 * O número só vem junto com a rua: o "1200" da Norte Sul não serve para a
 * Curitiba que a pessoa já tinha digitado.
 */
export function gpsFill(values: AddressFields, found: Suggested): Filled {
  const [type, name, number, district] = [text(found.streetType), text(found.streetName), text(found.number), text(found.neighborhood)];
  const fillsStreet = isBlank(values.streetName) && name !== "";
  const sameStreet = fillsStreet || (name !== "" && sameName(values.streetName, name));
  return {
    ...(fillsStreet ? { streetType: type || values.streetType, streetName: name } : {}),
    ...(isBlank(values.number) && number && sameStreet ? { number } : {}),
    ...(isBlank(values.neighborhood) && district ? { neighborhood: district } : {}),
  };
}

/**
 * Endereço inteiro escrito no Logradouro ("Av. Curitiba, 4447 - Centro, ..."):
 * a rua fica no Logradouro e o tipo vai para o Tipo (se não for "Outro");
 * número e bairro só entram nos campos vazios.
 */
export function typedAddressFill(values: AddressFields, line: TypedAddress): Filled {
  // "Outro" escolhido: o tipo escrito fica no nome, como a pessoa quis
  const typed = values.streetType === "Outro" ? null : line.typed;
  return {
    ...(typed ? { streetType: typed.streetType, streetName: typed.streetName } : { streetName: line.street }),
    ...(line.number && isBlank(values.number) ? { number: line.number } : {}),
    ...(line.neighborhood && isBlank(values.neighborhood) ? { neighborhood: line.neighborhood } : {}),
  };
}

export function pointError(point: LatLng | null): string | null {
  if (!point) return POINT_MISSING;
  return isInsideMunicipality(point) ? null : POINT_OUTSIDE;
}

/**
 * O que vai para o banco, já no formato de validBuilding (firestore.rules): o
 * endereço em uma linha (sem CEP), textos aparados, responsáveis só no plantão.
 */
export function buildingPayload(start: AddressStart, v: BuildingValues & { point: LatLng }): BuildingInput {
  return {
    name: v.name.trim(),
    type: v.type,
    address: addressToSave(start, v),
    lat: v.point.lat,
    lng: v.point.lng,
    phones: v.phones.map((p) => ({ type: p.type, number: onlyDigits(p.number) })),
    openingHours: v.openingHours.trim() || null,
    ownerIds: isDutyType(v.type) ? v.ownerIds : [],
    isOpen: v.isOpen,
    isOnDuty: v.isOnDuty,
    active: v.active,
  };
}

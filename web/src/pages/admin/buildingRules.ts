// O que o formulário de unidade aceita é o que o banco aceita (validBuilding,
// firestore.rules). Sem isso, um dado fora do limite passa no formulário, vai
// para a fila sem internet ("fica guardada neste aparelho") e some ao chegar.
import { isValidPhone } from "@/domain/documents";
import type { BuildingType } from "@/domain/types";
import { pointError, streetNameError, type AddressStart, type BuildingValues } from "./buildingFormModel";

/** isStr(name, 2, 200) */
export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 200;
/** optStr(openingHours, 120) */
export const OPENING_HOURS_MAX_LENGTH = 120;
/** phones.size() <= 5 */
export const MAX_PHONES = 5;
/** type in ['PUBLIC', 'PHARMACY', 'FUNERAL'] */
export const BUILDING_TYPES: readonly BuildingType[] = ["PUBLIC", "PHARMACY", "FUNERAL"];

export function nameError(name: string): string | null {
  const length = name.trim().length;
  if (length === 0) return "Informe o nome";
  if (length < NAME_MIN_LENGTH) return `Nome curto demais: use pelo menos ${NAME_MIN_LENGTH} letras`;
  if (length > NAME_MAX_LENGTH) return `Nome longo demais: use até ${NAME_MAX_LENGTH} caracteres`;
  return null;
}

export function openingHoursError(hours: string): string | null {
  return hours.trim().length > OPENING_HOURS_MAX_LENGTH ? `Horário longo demais: use até ${OPENING_HOURS_MAX_LENGTH} caracteres` : null;
}

type Errors = Record<string, string>;

function phoneErrors(phones: BuildingValues["phones"]): Errors {
  const errors: Errors = phones.length > MAX_PHONES ? { phones: `Até ${MAX_PHONES} telefones` } : {};
  return phones.reduce<Errors>((all, phone, index) => (isValidPhone(phone.number) ? all : { ...all, [`phones.${index}.number`]: "Telefone inválido" }), errors);
}

/**
 * Os erros do formulário inteiro, campo a campo (chaves do Mantine Form).
 * Vazio = o que buildingPayload monta passa em validBuilding.
 */
export function buildingErrors(start: AddressStart, values: BuildingValues): Errors {
  const fields: Array<[string, string | null]> = [
    ["type", BUILDING_TYPES.includes(values.type) ? null : "Escolha o tipo"],
    ["name", nameError(values.name)],
    ["streetName", streetNameError(start, values)],
    ["point", pointError(values.point)],
    ["openingHours", openingHoursError(values.openingHours)],
  ];
  const found = Object.fromEntries(fields.filter((entry): entry is [string, string] => entry[1] !== null));
  return { ...found, ...phoneErrors(values.phones) };
}

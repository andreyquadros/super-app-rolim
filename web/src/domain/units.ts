// Unidades públicas nas listas de escolha: as secretarias primeiro (é para
// elas que vai o problema na rua), depois escolas, postos e o resto.
import type { Building } from "./types";

const plain = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * "Secretaria Municipal de Saúde" ou uma sigla em maiúsculas ("SEMUSA",
 * "SEMED - Educação"). Só a sigla em maiúsculas: "Escola Sempre Viva" não é.
 */
export function isSecretariat(name: string): boolean {
  return plain(name).includes("secretaria") || /(^|[^A-Za-z])SEM[A-Z]{2,}($|[^A-Za-z])/.test(name.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}

interface Option {
  value: string;
  label: string;
}

export type UnitOptions = Array<Option | { group: string; items: Option[] }>;

/** Opções do campo, em grupos ("Secretarias", "Outras unidades") só quando os dois existem. */
export function unitOptions(units: ReadonlyArray<Pick<Building, "id" | "name">>): UnitOptions {
  const option = (unit: Pick<Building, "id" | "name">): Option => ({ value: unit.id, label: unit.name });
  const secretariats = units.filter((unit) => isSecretariat(unit.name)).map(option);
  const others = units.filter((unit) => !isSecretariat(unit.name)).map(option);
  if (secretariats.length === 0 || others.length === 0) return [...secretariats, ...others];
  return [
    { group: "Secretarias", items: secretariats },
    { group: "Outras unidades", items: others },
  ];
}

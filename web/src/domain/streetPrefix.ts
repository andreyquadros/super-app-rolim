// O tipo escrito na frente da rua ("Av. Curitiba") e o teto do Número. Módulo
// pequeno de propósito: geocoding.ts (também do app do cidadão) usa só isto, e o
// resto do endereço em uma linha (addressText.ts) fica no pacote do painel.
import type { StreetType } from "./catalog";

/** Teto do campo Número do formulário */
export const MAX_NUMBER_LENGTH = 20;

const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Abreviações e nomes de tipo que a pessoa digita no Logradouro (sem acento, minúsculas)
const TYPED_TYPES: Record<string, StreetType> = {
  r: "Rua",
  rua: "Rua",
  av: "Avenida",
  avda: "Avenida",
  avenida: "Avenida",
  tv: "Travessa",
  trav: "Travessa",
  travessa: "Travessa",
  al: "Alameda",
  alameda: "Alameda",
  linha: "Linha",
  estr: "Estrada",
  estrada: "Estrada",
  rod: "Rodovia",
  rodovia: "Rodovia",
  pc: "Praça",
  praca: "Praça",
};
const TYPED_PREFIX = /^(\S+?)(?:\.\s*|\s+)(\S.*)$/;

/**
 * Tipo escrito no começo da rua: "Av. Curitiba", "AV CURITIBA" → Avenida + o
 * nome. null quando o texto não começa com um tipo (ou só tem o tipo).
 */
export function splitTypedStreet(text: string): { streetType: StreetType; streetName: string } | null {
  const match = TYPED_PREFIX.exec(text.trim().replace(/\s+/g, " "));
  if (!match) return null;
  const streetType = TYPED_TYPES[plain(match[1])];
  return streetType ? { streetType, streetName: match[2] } : null;
}

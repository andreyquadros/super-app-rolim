// CEP pelo ViaCEP (gratuito, sem chave). Rolim de Moura tem um só CEP geral
// (76940-000), sem rua nem bairro: aqui o CEP confirma a cidade e a rua vem
// do que a pessoa digita. Se um dia vierem ruas, os campos são preenchidos.
import { IBGE_CODE } from "@/config/city";
import { splitStreet, type StreetType } from "@/domain/catalog";
import { onlyDigits } from "@/domain/documents";
import { fetchJson, HttpError } from "@/lib/http";

const VIACEP_URL = "https://viacep.com.br/ws";
const CEP_LENGTH = 8;
export const CEP_TIMEOUT_MS = 6000;
// Tetos para texto que vem de fora (o mesmo do formulário de endereço)
const MAX_CITY = 80;
const MAX_STREET = 160;
const MAX_NEIGHBORHOOD = 120;

/** Máscara enquanto digita: "76940000" → "76940-000". */
export function formatCep(value: string): string {
  const digits = onlyDigits(value).slice(0, CEP_LENGTH);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

export function isCompleteCep(value: string): boolean {
  return onlyDigits(value).length === CEP_LENGTH;
}

/**
 * Só um CEP, digitado ou colado ("76940000", "76.940-000", "76940 000",
 * "76940/000", "76940—000")? Texto com letras, vírgula ou mais de 8 algarismos
 * pode ser um endereço escrito no campo errado (o campo confere com looksLikeAddress).
 */
export function looksLikeCep(text: string): boolean {
  return /^[\d\s./\-–—]*$/.test(text) && onlyDigits(text).length <= CEP_LENGTH;
}

export type CepResult =
  | { status: "not-found" }
  | { status: "other-city"; city: string; uf: string }
  | {
      status: "found";
      /** null no CEP geral da cidade (sem rua) */
      street: { streetType: StreetType; streetName: string } | null;
      neighborhood: string | null;
    };

/** Texto de fora: só string, sem caracteres de controle, aparado e com teto. */
function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}

/**
 * Confere a resposta do ViaCEP (dado de fora: nada é aceito sem checar o tipo).
 * O código IBGE diz se o CEP é da cidade. Resposta sem sentido = erro.
 */
export function parseViaCep(body: unknown, cityCode: string = IBGE_CODE): CepResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new Error("Resposta inválida do serviço de CEP.");
  const data = body as Record<string, unknown>;
  // O ViaCEP responde { "erro": "true" } (texto) para CEP que não existe
  if (data.erro === true || data.erro === "true") return { status: "not-found" };
  const ibge = cleanText(data.ibge, 7);
  if (!/^\d{7}$/.test(ibge)) throw new Error("Resposta inválida do serviço de CEP.");
  if (ibge !== cityCode) {
    return { status: "other-city", city: cleanText(data.localidade, MAX_CITY) || "outra cidade", uf: cleanText(data.uf, 2).toUpperCase() };
  }
  const road = cleanText(data.logradouro, MAX_STREET);
  const neighborhood = cleanText(data.bairro, MAX_NEIGHBORHOOD);
  return { status: "found", street: road ? splitStreet(road) : null, neighborhood: neighborhood || null };
}

/** Consulta o CEP (8 dígitos). Falha de rede ou serviço lento: rejeita. */
export async function lookupCep(cep: string, signal?: AbortSignal): Promise<CepResult> {
  const digits = onlyDigits(cep);
  if (digits.length !== CEP_LENGTH) return { status: "not-found" };
  try {
    return parseViaCep(await fetchJson(`${VIACEP_URL}/${digits}/json/`, { signal, timeoutMs: CEP_TIMEOUT_MS }));
  } catch (e: unknown) {
    // 400 = formato que o ViaCEP não reconhece (ex.: 00000000)
    if (e instanceof HttpError && e.status === 400) return { status: "not-found" };
    throw e;
  }
}

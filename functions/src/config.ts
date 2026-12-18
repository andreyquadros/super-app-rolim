import { defineString, projectID } from "firebase-functions/params";

/** Mesma região do Firestore (São Paulo), mantendo os dados no Brasil. */
export const REGION = "southamerica-east1";

export const APP_NAME = "SUPER APP Rolim de Moura";
export const INSTITUTION = "Prefeitura Municipal de Rolim de Moura";
export const PARTNER_NAME = "Projeto Cidades Inteligentes";
export const MAINTAINER_LINE = `Uma iniciativa da Prefeitura de Rolim de Moura junto com o ${PARTNER_NAME}`;
/** Logo do parceiro servida pelo próprio app (caminho a partir do endereço público) */
export const PARTNER_LOGO_PATH = "/parceiros/cidades-inteligentes.png";

/** Tópico FCM no qual todo dispositivo registrado é inscrito. */
export const BROADCAST_TOPIC = "comunicados";

/**
 * Endereço público do app, usado nos links de e-mail (os de push: pushUrl).
 * Em produção, defina em functions/.env.<id-do-projeto>:
 *   APP_URL=https://app.rolimdemoura.ro.gov.br
 * Sem valor padrão de propósito: o deploy pede o endereço se ele faltar.
 */
export const APP_URL = defineString("APP_URL", {
  description: "Endereço público do app (ex.: https://app.rolimdemoura.ro.gov.br)",
});

export function isEmulator(): boolean {
  return process.env.FUNCTIONS_EMULATOR === "true";
}

/** Endereço do app validado: HTTPS em produção. */
export function appUrl(): string {
  const value = APP_URL.value().replace(/\/+$/, "");
  if (!isEmulator() && !value.startsWith("https://")) {
    throw new Error(`APP_URL inválido ("${value}"): use o endereço HTTPS do app em functions/.env.<id-do-projeto>`);
  }
  return value;
}

/**
 * Endereço dos links de push: o padrão do Firebase Hosting, e não o APP_URL. O
 * SDK do FCM no aparelho ignora o toque quando o link é de outro endereço, e os
 * aparelhos que ainda não atualizaram o app estão quase todos no antigo. Os
 * atualizados abrem o caminho no endereço deles (web/src/lib/pushClick.ts).
 */
export function pushUrl(): string {
  return `https://${projectID.value()}.web.app`;
}

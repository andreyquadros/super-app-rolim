// Quem da equipe responde cada pedido (espelha handlesIssue e managesBuilding
// em firestore.rules): a tela só oferece o que as regras vão aceitar.
import type { CitizenRequest } from "./types";

/** `scope`: as unidades da pessoa (null = todas, administrador). */
function managesUnit(buildingId: string, scope: string[] | null): boolean {
  return scope === null || scope.includes(buildingId);
}

/**
 * Pode mudar a situação e encaminhar: o problema na rua sem secretaria é de
 * qualquer servidor; com secretaria, só da equipe dela. A ouvidoria é sempre
 * da unidade.
 */
export function canHandle(request: Pick<CitizenRequest, "kind" | "buildingId">, isManager: boolean, scope: string[] | null): boolean {
  if (!isManager) return false;
  if (request.kind === "issues" && !request.buildingId) return true;
  return request.buildingId ? managesUnit(request.buildingId, scope) : false;
}

/** Filtro "Que eu atendo" da zeladoria: os pedidos das unidades da pessoa e os sem secretaria. */
export function isMineToHandle(request: Pick<CitizenRequest, "kind" | "buildingId">, scope: string[] | null): boolean {
  return canHandle(request, true, scope);
}

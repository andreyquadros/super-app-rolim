// O que a pessoa já viu, para o Salvar não gravar o que ela não viu: o
// marcador que a busca ou o GPS acabou de levar e os campos que o mapa acabou
// de preencher. Sem React: o useAddressLocator guarda um destes por gaveta.
import type { LatLng } from "@/domain/geo";
import { pinChangedSince } from "./addressLocator";

/**
 * Tempo para enxergar o que a busca ou o GPS acabou de mudar: o mesmo da
 * conferência depois de o Salvar parar (CONFIRM_LOOK_MS).
 */
export const PIN_LOOK_MS = 800;

/**
 * O que a pessoa via quando apertou o Salvar (antes de o campo sair de foco):
 * o marcador da tela e, se a busca ou o GPS acabou de trocá-lo, também o de
 * antes; e quantos preenchimentos do mapa ela já tinha visto.
 */
export interface SeenPin {
  points: ReadonlyArray<LatLng | null>;
  fills: number;
}

export interface UnseenChanges {
  /** A busca ou o GPS vai mover o marcador, que está em `from` */
  pinMoved: (from: LatLng | null, now: number) => void;
  /** O endereço do ponto do GPS entrou nos campos vazios (o número do mapa costuma errar) */
  filled: (now: number) => void;
  /** Ela mesma pôs, arrastou ou levou o marcador: ela o viu */
  placedByHer: () => void;
  /** O Salvar parou para ela conferir: o marcador e os campos estão à vista */
  shown: () => void;
  /**
   * O que ela pode estar vendo agora. Uma mudança de menos de PIN_LOOK_MS
   * atrás ainda não foi vista: uma resposta que chega 100 ms antes do toque no
   * Salvar não passa por vista.
   */
  snapshot: (current: LatLng | null, now: number) => SeenPin;
  /** O marcador ou os campos mudaram desde `seen`: ela confere antes de gravar */
  changedSince: (seen: SeenPin, current: LatLng | null) => boolean;
}

export function createUnseenChanges(lookMs: number = PIN_LOOK_MS): UnseenChanges {
  let move: { from: LatLng | null; at: number } | null = null;
  let fills = 0;
  let lastFillAt = Number.NEGATIVE_INFINITY;
  const recentMove = (now: number) => (move !== null && now - move.at < lookMs ? move : null);
  return {
    // Dois movimentos seguidos (o Tipo corrigido, a resposta depois do GPS): vale o ponto de antes do primeiro
    pinMoved: (from, now) => {
      const recent = recentMove(now);
      move = { from: recent ? recent.from : from, at: now };
    },
    filled: (now) => {
      fills += 1;
      lastFillAt = now;
    },
    placedByHer: () => {
      move = null;
    },
    shown: () => {
      move = null;
      lastFillAt = Number.NEGATIVE_INFINITY;
    },
    snapshot: (current, now) => {
      const recent = recentMove(now);
      return { points: recent ? [recent.from, current] : [current], fills: now - lastFillAt < lookMs ? fills - 1 : fills };
    },
    changedSince: (seen, current) => fills > seen.fills || seen.points.some((point) => pinChangedSince(point, current)),
  };
}

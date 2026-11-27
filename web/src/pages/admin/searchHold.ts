// A busca do endereço e o toque em andamento (lib/pressHold.ts), sem React:
// o que a busca diz durante um toque espera o fim dele, e o Salvar espera a
// busca e o toque antes de comparar o marcador.
import type { StreetQuery } from "@/data/geocoding";
import type { PressHold } from "@/lib/pressHold";
import type { AddressSearch, SearchEvents } from "./addressSearch";
import type { SeenPin } from "./seenPin";

/**
 * O fim da espera do Salvar: "ready" (pode gravar), "moved" (o marcador mudou
 * desde o toque no Salvar: a pessoa confere antes) ou "closed" (a gaveta fechou).
 */
export type SettleOutcome = "ready" | "moved" | "closed";

/**
 * Tudo pela mesma fila do toque, na ordem em que chegou: uma resposta guardada
 * durante o toque não passa à frente da busca que começou depois dela. Resposta
 * e falha são conferidas de novo quando enfim entram (`isCurrent`).
 */
export function holdSearchEvents(hold: PressHold, isCurrent: (query: StreetQuery) => boolean, events: SearchEvents): SearchEvents {
  return {
    started: () => hold.run(events.started),
    cancelled: () => hold.run(events.cancelled),
    // Segurada no toque: outro endereço entrou depois dela, não vale mais (e a troca
    // do Tipo que ela traria cancelaria a busca nova, deixando o "Procurando…" para sempre)
    answered: (result, query) =>
      hold.run(() => {
        if (isCurrent(query)) events.answered(result, query);
      }),
    failed: (query) =>
      hold.run(() => {
        if (isCurrent(query)) events.failed(query);
      }),
  };
}

/**
 * Espera a busca acabar e, se a pessoa está apertando algo (o mapa, o marcador,
 * o Cancelar), o fim desse toque: a resposta não entra debaixo do dedo. O toque
 * pode ter começado outra busca (o campo saiu de foco), daí a volta.
 * false: a gaveta fechou.
 */
async function untilQuiet(runner: Pick<AddressSearch, "settle">, hold: PressHold): Promise<boolean> {
  for (;;) {
    if (!(await runner.settle())) return false;
    if (!hold.isPressing()) return true;
    await hold.released();
  }
}

export interface SaveWait {
  runner: Pick<AddressSearch, "search" | "settle">;
  hold: PressHold;
  /** O que a pessoa pode estar vendo agora (seenPin.ts) */
  seenNow: () => SeenPin;
  /** O marcador ou os campos mudaram desde `seen` (seenPin.ts) */
  changedSince: (seen: SeenPin) => boolean;
  /** A busca pode mover o marcador agora (ninguém o pôs, ou foi ela)? */
  searchCanMove: () => boolean;
}

/**
 * Antes de gravar: procura se o endereço mudou e espera a resposta quando ela
 * pode mover o marcador. `seen`: o que ela via no toque do Salvar (a resposta
 * guardada chega quando o campo sai de foco, antes daqui); sem ele (teclado),
 * o que ela vê agora.
 */
export async function waitForSave({ runner, hold, seenNow, changedSince, searchCanMove }: SaveWait, query: StreetQuery, seen?: SeenPin): Promise<SettleOutcome> {
  const before = seen ?? seenNow();
  runner.search(query);
  // O clique já chegou ao Salvar: o que esperava o fim do toque entra agora
  hold.flush();
  // Marcador da pessoa: a busca não o move, nada a esperar
  if (searchCanMove() && !(await untilQuiet(runner, hold))) return "closed";
  return changedSince(before) ? "moved" : "ready";
}

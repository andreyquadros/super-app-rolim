// Nada muda debaixo do dedo. O toque no Salvar (ou no mapa) tira o foco do
// campo do endereço e dispara a busca; uma resposta rápida ou guardada chegava
// antes de soltar o botão, aparecia o "Levar o marcador…" (ou uma frase maior),
// o Salvar descia 45 px e o clique caía no vazio. Enquanto um toque está em
// andamento, o que chega espera o fim dele.

export interface PressHold {
  /** Começou um toque ou clique */
  press: () => void;
  /** O toque acabou: o que esperava acontece agora */
  release: () => void;
  /** Acontece já, ou ao fim do toque em andamento */
  run: (task: () => void) => void;
  /** O que esperava acontece já (o clique já chegou ao Salvar) */
  flush: () => void;
  /** A tela fechou: o que esperava não acontece mais */
  reset: () => void;
  isPressing: () => boolean;
  /**
   * Na hora, sem toque em andamento; senão, quando ele acaba (depois do que
   * esperava por ele) ou quando a tela fecha. O Salvar que espera a busca não
   * aplica a resposta no meio de um toque no mapa que começou durante a espera.
   */
  released: () => Promise<void>;
}

export function createPressHold(): PressHold {
  let pressing = false;
  let waiting: ReadonlyArray<() => void> = [];
  let sleepers: ReadonlyArray<() => void> = [];
  const flush = () => {
    const tasks = waiting;
    waiting = [];
    tasks.forEach((task) => task());
  };
  const wake = () => {
    const resolvers = sleepers;
    sleepers = [];
    resolvers.forEach((resolve) => resolve());
  };
  return {
    press: () => {
      pressing = true;
    },
    release: () => {
      pressing = false;
      flush();
      wake();
    },
    run: (task) => {
      if (pressing) waiting = [...waiting, task];
      else task();
    },
    flush,
    reset: () => {
      pressing = false;
      waiting = [];
      wake();
    },
    isPressing: () => pressing,
    released: () =>
      pressing
        ? new Promise<void>((resolve) => {
            sleepers = [...sleepers, resolve];
          })
        : Promise.resolve(),
  };
}

/**
 * Um clique que não é uma escolha: o segundo de um duplo clique (detail 2 ou
 * mais), ou um clique do mouse ou do dedo só `elapsedMs` depois de o botão
 * aparecer, cedo demais para ter mirado nele (o Safari dá detail 1 aos dois
 * toques de um toque duplo). O teclado (detail 0) sempre vale.
 */
export function isHastyClick(detail: number, elapsedMs: number, armMs: number): boolean {
  return detail > 1 || (detail === 1 && elapsedMs < armMs);
}

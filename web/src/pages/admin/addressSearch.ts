// A fila da busca pelo endereço, sem React (testável sem navegador): uma
// consulta por vez, a nova cancela a anterior, resposta guardada por endereço,
// resposta atrasada de um endereço antigo descartada e espera depois de falha.
import { streetSearchText, type GeocodeResult, type StreetQuery } from "@/data/geocoding";
import { HttpError, isAbortError } from "@/lib/http";

/** Mapa sobrecarregado (429) ou fora do ar (503) sem dizer até quando: o mesmo endereço espera 1 minuto */
export const BUSY_BACKOFF_MS = 60_000;
/** Falha de rede ou demora: o mesmo endereço é tentado de novo uma vez (ao sair de um campo); depois, espera */
const RETRIES_AFTER_FAILURE = 1;

export type Geocode = (query: StreetQuery, signal: AbortSignal) => Promise<GeocodeResult | null>;

export interface SearchEvents {
  /** Começou uma consulta de verdade (resposta guardada não passa por aqui) */
  started: () => void;
  /** O logradouro ficou curto demais: a consulta em andamento foi cancelada */
  cancelled: () => void;
  /** Resposta para o endereço que ainda está no formulário */
  answered: (result: GeocodeResult | null, query: StreetQuery) => void;
  failed: (query: StreetQuery) => void;
}

export interface AddressSearch {
  /** Procura só se o endereço mudou desde a última busca */
  search: (query: StreetQuery) => void;
  /**
   * Espera a consulta em andamento (e as que a substituírem) terminar.
   * false quando a fila parou (a gaveta fechou): quem esperava desiste.
   */
  settle: () => Promise<boolean>;
  /** Dá o endereço por resolvido, com a resposta já conhecida (se houver) */
  remember: (query: StreetQuery, result?: GeocodeResult | null) => void;
  /**
   * O endereço ainda é o do formulário (nenhum outro entrou depois dele)? A
   * resposta segurada durante um toque é conferida de novo quando enfim entra.
   */
  isCurrent: (query: StreetQuery) => boolean;
  /** Cancela a consulta em andamento e não procura mais (a gaveta fechou) */
  stop: () => void;
  /** Volta a procurar (o React monta, desmonta e remonta em desenvolvimento) */
  start: () => void;
}

/** "4447 avenida curitiba": a mesma chave = o mesmo pedido ao mapa */
export function searchKey(query: StreetQuery): string | null {
  return streetSearchText(query)?.toLocaleLowerCase("pt-BR") ?? null;
}

interface Running {
  controller: AbortController;
  done: Promise<void>;
}

/** Falhas seguidas de um endereço e até quando ele não é pedido de novo */
interface Failure {
  attempts: number;
  until: number;
}

/** Estado da fila (uma por formulário aberto) */
interface Queue {
  geocode: Geocode;
  events: SearchEvents;
  cache: Map<string, GeocodeResult | null>;
  failures: Map<string, Failure>;
  lastKey: string | null;
  running: Running | null;
  stopped: boolean;
  now: () => number;
}

/** 429/503: o tempo pedido pelo serviço (ou 1 minuto). Rede: uma nova tentativa, depois 1 minuto. */
export function nextFailure(previous: Failure | undefined, error: unknown, now: number): Failure {
  const attempts = (previous?.attempts ?? 0) + 1;
  if (error instanceof HttpError && (error.status === 429 || error.status === 503)) {
    return { attempts, until: now + (error.retryAfterMs ?? BUSY_BACKOFF_MS) };
  }
  return { attempts, until: attempts > RETRIES_AFTER_FAILURE ? now + BUSY_BACKOFF_MS : now };
}

/** O endereço falhou e ainda não é hora de pedir de novo */
const waiting = (queue: Queue, key: string) => (queue.failures.get(key)?.until ?? 0) > queue.now();
/** O endereço falhou e já pode ser pedido de novo (o mesmo, sem mudança no formulário; nada em andamento) */
const retryDue = (queue: Queue, key: string | null) =>
  key !== null && queue.running === null && queue.failures.has(key) && !waiting(queue, key);

function cancelRunning(queue: Queue) {
  queue.running?.controller.abort();
  queue.running = null;
}

async function consult(queue: Queue, query: StreetQuery, key: string, controller: AbortController): Promise<void> {
  try {
    const result = await queue.geocode(query, controller.signal);
    queue.cache.set(key, result);
    queue.failures.delete(key);
    if (queue.running?.controller === controller) queue.running = null;
    // Outro endereço entrou no formulário enquanto esperava: esta resposta não vale mais
    if (!controller.signal.aborted && queue.lastKey === key) queue.events.answered(result, query);
  } catch (e: unknown) {
    if (controller.signal.aborted || isAbortError(e)) return;
    // Sair dos campos sem mudar nada não repete o pedido antes da hora (o mapa pediu calma)
    queue.failures.set(key, nextFailure(queue.failures.get(key), e, queue.now()));
    if (queue.lastKey === key) queue.events.failed(query);
  } finally {
    if (queue.running?.controller === controller) queue.running = null;
  }
}

function search(queue: Queue, query: StreetQuery) {
  const key = searchKey(query);
  if (queue.stopped || (key === queue.lastKey && !retryDue(queue, key))) return;
  // Qualquer endereço novo cancela a consulta anterior, antes da resposta guardada
  cancelRunning(queue);
  queue.lastKey = key;
  if (!key) {
    queue.events.cancelled();
    return;
  }
  const cached = queue.cache.get(key);
  if (cached !== undefined) {
    queue.events.answered(cached, query);
    return;
  }
  // Voltou a um endereço que falhou há pouco: a mesma frase de falha, sem novo pedido
  if (waiting(queue, key)) {
    queue.events.failed(query);
    return;
  }
  const controller = new AbortController();
  queue.events.started();
  queue.running = { controller, done: consult(queue, query, key, controller) };
}

function remember(queue: Queue, query: StreetQuery, result?: GeocodeResult | null) {
  // Uma consulta de outro endereço ainda corria: não vale mais
  if (queue.running) {
    cancelRunning(queue);
    queue.events.cancelled();
  }
  const key = searchKey(query);
  queue.lastKey = key;
  if (key && result !== undefined) queue.cache.set(key, result);
}

/**
 * `initial`: endereço com que o formulário abriu (sair do campo sem mudar não
 * procura). `now`: relógio (os testes trocam).
 */
export function createAddressSearch(
  geocode: Geocode,
  events: SearchEvents,
  initial: StreetQuery | null = null,
  now: () => number = Date.now,
): AddressSearch {
  const queue: Queue = {
    geocode,
    events,
    cache: new Map(),
    failures: new Map(),
    lastKey: initial ? searchKey(initial) : null,
    running: null,
    stopped: false,
    now,
  };
  return {
    search: (query) => search(queue, query),
    settle: async () => {
      while (queue.running) await queue.running.done;
      return !queue.stopped;
    },
    remember: (query, result) => remember(queue, query, result),
    isCurrent: (query) => !queue.stopped && searchKey(query) === queue.lastKey,
    stop: () => {
      queue.stopped = true;
      cancelRunning(queue);
    },
    start: () => {
      queue.stopped = false;
    },
  };
}

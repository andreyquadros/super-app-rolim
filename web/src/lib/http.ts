// Consultas a serviços públicos de fora (CEP, endereço no mapa): tempo-limite,
// cancelamento e um intervalo mínimo entre pedidos.

/** Erro de quem cancelou o pedido (outra busca começou, a tela fechou). */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

const abortError = () => new DOMException("Pedido cancelado", "AbortError");

/** Espera `ms`; rejeita com AbortError se o sinal for cancelado antes. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class HttpError extends Error {
  /** `retryAfterMs`: quanto o serviço pediu para esperar (cabeçalho Retry-After), se disse */
  constructor(
    readonly status: number,
    readonly retryAfterMs: number | null = null,
  ) {
    super(`Serviço indisponível (${status})`);
    this.name = "HttpError";
  }
}

/** Teto da espera pedida pelo serviço: um valor absurdo não trava a busca por horas */
export const MAX_RETRY_AFTER_MS = 10 * 60_000;

/**
 * Retry-After em segundos ("120") ou data HTTP. Dado de fora: valor que não
 * se entende = null; negativo vira 0; acima do teto, o teto.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  const text = value?.trim() ?? "";
  if (text === "") return null;
  // Data HTTP tem o dia da semana e o mês por extenso ("Wed, 21 Oct 2026 07:28:00 GMT")
  const ms = /^\d+$/.test(text) ? Number(text) * 1000 : /[a-z]/i.test(text) ? Date.parse(text) - now : Number.NaN;
  if (!Number.isFinite(ms)) return null;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

interface FetchJsonOptions {
  signal?: AbortSignal;
  timeoutMs: number;
}

/**
 * GET de JSON com tempo-limite. O cancelamento de quem chamou chega como
 * AbortError; o tempo esgotado chega como erro comum (serviço lento).
 */
export async function fetchJson(url: string, { signal, timeoutMs }: FetchJsonOptions): Promise<unknown> {
  if (signal?.aborted) throw abortError();
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, timeoutMs);
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new HttpError(response.status, parseRetryAfter(response.headers.get("Retry-After")));
    return (await response.json()) as unknown;
  } catch (e: unknown) {
    if (isAbortError(e) && !signal?.aborted) throw new Error("O serviço demorou demais para responder.");
    throw e;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export interface RateLimiter {
  /** Espera a vez do próximo pedido; resolve logo antes de o pedido sair. */
  wait: (signal?: AbortSignal) => Promise<void>;
}

/**
 * No máximo um pedido a cada `gapMs`. A vez é marcada só quando o pedido sai:
 * quem desiste enquanto espera (busca substituída por outra) não ocupa lugar.
 */
export function createRateLimiter(gapMs: number, now: () => number = () => Date.now()): RateLimiter {
  let lastSent = Number.NEGATIVE_INFINITY;
  return {
    wait: async (signal) => {
      for (;;) {
        if (signal?.aborted) throw abortError();
        const remaining = lastSent + gapMs - now();
        if (remaining <= 0) {
          lastSent = now();
          return;
        }
        await sleep(remaining, signal);
      }
    },
  };
}

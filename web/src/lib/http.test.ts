import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter, fetchJson, HttpError, isAbortError, MAX_RETRY_AFTER_MS, parseRetryAfter, sleep } from "./http";

describe("createRateLimiter", () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  it("o primeiro pedido sai na hora; os seguintes, um por intervalo, na ordem", async () => {
    const limiter = createRateLimiter(1000);
    const done: number[] = [];
    void limiter.wait().then(() => done.push(Date.now()));
    void limiter.wait().then(() => done.push(Date.now()));
    void limiter.wait().then(() => done.push(Date.now()));
    await vi.advanceTimersByTimeAsync(2500);
    expect(done).toEqual([0, 1000, 2000]);
  });

  it("depois de um tempo parado, não espera", async () => {
    const limiter = createRateLimiter(1000);
    await limiter.wait();
    await vi.advanceTimersByTimeAsync(5000);
    const started = Date.now();
    await limiter.wait();
    expect(Date.now()).toBe(started);
  });

  it("cancelado enquanto espera: rejeita com AbortError", async () => {
    const limiter = createRateLimiter(1000);
    await limiter.wait();
    const controller = new AbortController();
    const waiting = limiter.wait(controller.signal);
    controller.abort();
    await expect(waiting).rejects.toSatisfy(isAbortError);
  });

  it("quem desiste da fila não atrasa o próximo: ele sai 1 s depois do último pedido enviado", async () => {
    const limiter = createRateLimiter(1000);
    await limiter.wait(); // pedido enviado em 0
    for (let i = 0; i < 5; i += 1) {
      const controller = new AbortController();
      const waiting = limiter.wait(controller.signal);
      await vi.advanceTimersByTimeAsync(30);
      controller.abort();
      await expect(waiting).rejects.toSatisfy(isAbortError);
    }
    let sentAt = -1;
    void limiter.wait().then(() => (sentAt = Date.now()));
    await vi.advanceTimersByTimeAsync(2000);
    expect(sentAt).toBe(1000);
  });
});

describe("sleep", () => {
  it("sinal já cancelado rejeita na hora", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(sleep(10, controller.signal)).rejects.toSatisfy(isAbortError);
  });
});

describe("parseRetryAfter", () => {
  it("segundos ou data HTTP; o resto é ignorado (dado de fora)", () => {
    expect(parseRetryAfter("120")).toBe(120_000);
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:30 GMT", Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"))).toBe(30_000);
    expect(parseRetryAfter("ontem", 0)).toBeNull();
    expect(parseRetryAfter("-5")).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("  ")).toBeNull();
  });

  it("data no passado vira 0; espera absurda fica no teto", () => {
    expect(parseRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT", Date.parse("Wed, 21 Oct 2026 08:00:00 GMT"))).toBe(0);
    expect(parseRetryAfter("999999")).toBe(MAX_RETRY_AFTER_MS);
  });
});

describe("fetchJson", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("resposta de erro vira HttpError com o status e o Retry-After", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("devagar", { status: 429, headers: { "Retry-After": "30" } })));
    const error = await fetchJson("https://exemplo.test", { timeoutMs: 1000 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 429, retryAfterMs: 30_000 });
  });
});

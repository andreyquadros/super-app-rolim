import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EDGE_GAP, isTypingField, reveal, scrollToShow, SMOOTH_SCROLL_MS } from "./reveal";

// Faixa visível da gaveta numa tela de 438 px (laptop 1366×768 com zoom de 150%): título até 60
const DRAWER = { top: 60, bottom: 438 };

describe("scrollToShow", () => {
  it("já à vista: não rola", () => {
    expect(scrollToShow({ top: 100, bottom: 360 }, DRAWER, null)).toBe(0);
  });

  it("abaixo da faixa: desce o mínimo para o fim aparecer", () => {
    expect(scrollToShow({ top: 300, bottom: 560 }, DRAWER, null)).toBe(560 - (438 - EDGE_GAP));
  });

  it("maior que a faixa: o começo fica no topo, nunca acima dele", () => {
    expect(scrollToShow({ top: 300, bottom: 900 }, DRAWER, null)).toBe(300 - (60 + EDGE_GAP));
  });

  it("acima da faixa (atrás do título): sobe até o começo", () => {
    expect(scrollToShow({ top: 20, bottom: 280 }, DRAWER, null)).toBe(20 - (60 + EDGE_GAP));
  });

  it("campo em foco acima do mapa: desce só até o campo encostar no título", () => {
    // Bairro em 191..233 e o mapa em 300..560 (precisaria descer 130; o Bairro só pode subir 123)
    const delta = scrollToShow({ top: 300, bottom: 560 }, DRAWER, { top: 191, bottom: 233 });
    expect(delta).toBe(191 - (60 + EDGE_GAP));
    expect(191 - delta).toBeGreaterThanOrEqual(DRAWER.top);
  });

  it("campo em foco com espaço de sobra: o mapa aparece inteiro", () => {
    expect(scrollToShow({ top: 300, bottom: 560 }, DRAWER, { top: 280, bottom: 320 })).toBe(560 - (438 - EDGE_GAP));
  });

  it("campo em foco já escondido ou colado no título: não rola", () => {
    expect(scrollToShow({ top: 300, bottom: 560 }, DRAWER, { top: 40, bottom: 82 })).toBe(0);
  });

  it("campo em foco abaixo (o Salvar) e o mapa acima: sobe só até o campo encostar no fim", () => {
    const delta = scrollToShow({ top: -200, bottom: 60 }, DRAWER, { top: 380, bottom: 420 });
    expect(delta).toBe(420 - (438 - EDGE_GAP));
    expect(420 - delta).toBeLessThanOrEqual(DRAWER.bottom);
  });
});

/** Gaveta falsa: quem rola, com o título grudado no topo; guarda as rolagens pedidas */
function fakeDrawer() {
  const scrolls: ScrollToOptions[] = [];
  const header = { getBoundingClientRect: () => ({ top: 0, bottom: 60 }) };
  const scroller = {
    scrollHeight: 1200,
    clientHeight: 438,
    children: [header],
    getBoundingClientRect: () => ({ top: 0, bottom: 438 }),
    scrollBy: (options: ScrollToOptions) => scrolls.push(options),
    contains: () => true,
    parentElement: null,
  };
  const target = {
    isConnected: true,
    rect: { top: 300, bottom: 560 },
    parentElement: scroller,
    getBoundingClientRect: () => target.rect,
    contains: () => false,
  };
  return { scrolls, target, asElement: target as unknown as HTMLElement, header, scroller };
}

type Listener = () => void;

/** Ouvintes da janela falsa, com o `signal` do AbortController (para parar de ouvir) */
function fakeListeners() {
  const listeners = new Map<string, Set<Listener>>();
  const addEventListener = (type: string, fn: Listener, options?: { signal?: AbortSignal }) => {
    const set = listeners.get(type) ?? new Set<Listener>();
    listeners.set(type, set.add(fn));
    options?.signal?.addEventListener("abort", () => set.delete(fn));
  };
  const dispatch = (type: string) => listeners.get(type)?.forEach((fn) => fn());
  return { addEventListener, dispatch, count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0) };
}

let page = fakeListeners();

function withPage(reduce: boolean, drawer: ReturnType<typeof fakeDrawer>) {
  page = fakeListeners();
  vi.stubGlobal("window", {
    innerHeight: 438,
    matchMedia: () => ({ matches: reduce }),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    addEventListener: page.addEventListener,
  });
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("document", { activeElement: null, body: null });
  vi.stubGlobal("getComputedStyle", (el: unknown) => ({
    overflowY: el === drawer.scroller ? "auto" : "visible",
    position: el === drawer.header ? "sticky" : "static",
  }));
}

describe("reveal", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("reduzir movimento: rola na hora, uma vez, dentro da gaveta", () => {
    const drawer = fakeDrawer();
    withPage(true, drawer);
    reveal(drawer.asElement);
    vi.advanceTimersByTime(SMOOTH_SCROLL_MS);
    expect(drawer.scrolls).toEqual([{ top: 560 - (438 - EDGE_GAP), behavior: "auto" }]);
  });

  it("rolagem suave que chegou: nada mais", () => {
    const drawer = fakeDrawer();
    withPage(false, drawer);
    reveal(drawer.asElement);
    drawer.target.rect = { top: 170, bottom: 430 };
    vi.advanceTimersByTime(SMOOTH_SCROLL_MS);
    expect(drawer.scrolls).toEqual([{ top: 560 - (438 - EDGE_GAP), behavior: "smooth" }]);
  });

  it("rolagem suave largada no meio (Safari): completa na hora o que falta", () => {
    const drawer = fakeDrawer();
    withPage(false, drawer);
    reveal(drawer.asElement);
    drawer.target.rect = { top: 250, bottom: 510 };
    vi.advanceTimersByTime(SMOOTH_SCROLL_MS);
    expect(drawer.scrolls).toEqual([
      { top: 560 - (438 - EDGE_GAP), behavior: "smooth" },
      { top: 510 - (438 - EDGE_GAP), behavior: "auto" },
    ]);
  });

  it("a pessoa rolou durante a rolagem suave: a tela é dela, nada de puxar de volta", () => {
    const drawer = fakeDrawer();
    withPage(false, drawer);
    reveal(drawer.asElement);
    drawer.target.rect = { top: 250, bottom: 510 };
    // Tocar ou digitar no próximo campo não conta como rolar
    page.dispatch("touchstart");
    page.dispatch("keydown");
    page.dispatch("touchmove");
    vi.advanceTimersByTime(SMOOTH_SCROLL_MS);
    expect(drawer.scrolls).toEqual([{ top: 560 - (438 - EDGE_GAP), behavior: "smooth" }]);
    // Depois da rolagem suave, ninguém fica ouvindo a janela
    expect(page.count()).toBe(0);
  });

  it("o campo em foco (Bairro) fica abaixo do título da gaveta", () => {
    const drawer = fakeDrawer();
    withPage(true, drawer);
    const Element = globalThis.HTMLElement as unknown as new () => object;
    // A caixa em 191..233 e o rótulo "Bairro" logo acima, em 167..187: os dois ficam abaixo do título
    const label = { getBoundingClientRect: () => ({ top: 167, bottom: 187 }) };
    const bairro = Object.assign(new Element(), { tagName: "INPUT", type: "text", labels: [label], getBoundingClientRect: () => ({ top: 191, bottom: 233 }) });
    vi.stubGlobal("document", { activeElement: bairro, body: null });
    reveal(drawer.asElement);
    expect(drawer.scrolls).toEqual([{ top: 167 - (60 + EDGE_GAP), behavior: "auto" }]);
  });

  it.each([
    ["a gaveta (toque no vazio)", "SECTION", undefined],
    ["o botão tocado (Safari) ou o Fechar do título", "BUTTON", undefined],
    ["a chave Ativa", "INPUT", "checkbox"],
  ])("com %s em foco, o mapa entra inteiro na tela", (_, tagName, type) => {
    const drawer = fakeDrawer();
    withPage(true, drawer);
    const Element = globalThis.HTMLElement as unknown as new () => object;
    // Acima da faixa visível: como campo de digitar, ele seguraria a rolagem em 0
    const focused = Object.assign(new Element(), { tagName, type, getBoundingClientRect: () => ({ top: -400, bottom: 900 }) });
    vi.stubGlobal("document", { activeElement: focused, body: null });
    reveal(drawer.asElement);
    expect(drawer.scrolls).toEqual([{ top: 560 - (438 - EDGE_GAP), behavior: "auto" }]);
  });

  it("isTypingField: só o que se digita", () => {
    const field = (tagName: string, extra: object = {}) => ({ tagName, isContentEditable: false, ...extra }) as unknown as HTMLElement;
    expect(isTypingField(field("INPUT", { type: "text" }))).toBe(true);
    expect(isTypingField(field("INPUT", { type: "search" }))).toBe(true);
    expect(isTypingField(field("TEXTAREA"))).toBe(true);
    expect(isTypingField(field("DIV", { isContentEditable: true }))).toBe(true);
    expect(isTypingField(field("INPUT", { type: "radio" }))).toBe(false);
    expect(isTypingField(field("BUTTON"))).toBe(false);
    expect(isTypingField(field("SECTION"))).toBe(false);
  });

  it("elemento que saiu da tela (gaveta fechada): não insiste", () => {
    const drawer = fakeDrawer();
    withPage(false, drawer);
    reveal(drawer.asElement);
    drawer.target.isConnected = false;
    vi.advanceTimersByTime(SMOOTH_SCROLL_MS);
    expect(drawer.scrolls).toHaveLength(1);
    reveal(null);
  });
});

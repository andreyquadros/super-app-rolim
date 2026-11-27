import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { signIn, waitForSettled } from "./helpers";

// Serviços simulados do cadastro de unidade: o teste nunca consulta o ViaCEP
// nem o Nominatim de verdade (regra de uso do Nominatim) e conta os pedidos.
// A busca imita o Nominatim real em Rolim de Moura: acha "Avenida Curitiba" e
// "Curitiba" (sem tipo), mas não "Rua Curitiba"; e acha a rua cujo nome tem
// todas as palavras procuradas ("Norte" → "Avenida Norte Sul").

export const ROADS: Record<string, { lat: string; lon: string }> = {
  "Avenida Curitiba": { lat: "-11.7183493", lon: "-61.7782742" },
  "Avenida Norte Sul": { lat: "-11.7300000", lon: "-61.7700000" },
};
export const CURITIBA_LAT = "-11.718349";
export const NORTE_SUL_LAT = "-11.730000";
export const GPS = { latitude: -11.7262, longitude: -61.7791 };
export const CACOAL = { latitude: -11.438, longitude: -61.447 };

const VIACEP: Record<string, object> = {
  "76940000": { cep: "76940-000", logradouro: "", bairro: "", localidade: "Rolim de Moura", uf: "RO", ibge: "1100288" },
  "78987000": { cep: "78987-000", logradouro: "", bairro: "", localidade: "Cidade de Teste", uf: "MT", ibge: "5100000" },
};
// PNG de 1×1 transparente no lugar dos blocos do OpenStreetMap
const TILE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

export interface Calls {
  cep: string[];
  /** CEPs que o simulador já respondeu (com atraso ou não) */
  cepAnswered: string[];
  search: Array<{ street: string; params: URLSearchParams; at: number }>;
  /** Pedidos de busca que o simulador já terminou de atender (com atraso ou não) */
  answered: string[];
  reverse: number;
  /** Pedidos do endereço do ponto já respondidos */
  reverseAnswered: number;
}

export interface MockOptions {
  /** Atraso (ms) da resposta da busca cujo texto contém a chave ("norte sul") */
  delays?: Record<string, number>;
  /** Atraso de toda busca */
  searchDelay?: number;
  cepDelay?: number;
  /** Resposta do endereço do ponto (GPS); o padrão é a Avenida Norte Sul, 1200 */
  reverse?: object;
  reverseDelay?: number;
  /** Status HTTP de toda busca (429 = o Nominatim pedindo calma) */
  searchStatus?: number;
}

const plain = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const words = (v: string) => plain(v).split(/\s+/).filter(Boolean);

/** O que o Nominatim acharia para o texto da rua ("4447 Avenida Curitiba", "Curitiba", "Norte"). */
function lookup(street: string): object[] {
  const name = plain(street.replace(/^\d\S*\s+/, ""));
  const exact = Object.keys(ROADS).find((r) => plain(r) === name || plain(r.split(" ").slice(1).join(" ")) === name);
  const road = exact ?? Object.keys(ROADS).find((r) => words(name).every((word) => words(r).includes(word)));
  if (!road) return [];
  return [{ ...ROADS[road], category: "highway", type: "residential", place_rank: 26, name: road, address: { road, city: "Rolim de Moura" } }];
}

export async function mockServices(page: Page, options: MockOptions = {}): Promise<Calls> {
  const calls: Calls = { cep: [], cepAnswered: [], search: [], answered: [], reverse: 0, reverseAnswered: 0 };
  await page.route("https://viacep.com.br/**", async (route) => {
    const digits = /\/ws\/(\d{8})\//.exec(route.request().url())?.[1] ?? "";
    calls.cep.push(digits);
    if (options.cepDelay) await wait(options.cepDelay);
    await route.fulfill({ json: VIACEP[digits] ?? { erro: "true" } }).catch(() => undefined);
    calls.cepAnswered.push(digits);
  });
  await page.route("https://nominatim.openstreetmap.org/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/search") {
      calls.reverse += 1;
      if (options.reverseDelay) await wait(options.reverseDelay);
      await route.fulfill({ json: { address: options.reverse ?? { road: "Avenida Norte Sul", house_number: "1200", suburb: "Centro" } } }).catch(() => undefined);
      calls.reverseAnswered += 1;
      return;
    }
    const street = url.searchParams.get("street") ?? "";
    calls.search.push({ street, params: url.searchParams, at: Date.now() });
    const delay = Object.entries(options.delays ?? {}).find(([key]) => plain(street).includes(key))?.[1] ?? options.searchDelay ?? 0;
    if (delay) await wait(delay);
    // A página pode ter cancelado o pedido enquanto ele esperava
    const answer = options.searchStatus ? { status: options.searchStatus, json: [] } : { json: lookup(street) };
    await route.fulfill(answer).catch(() => undefined);
    calls.answered.push(street);
  });
  await page.route(/tile\.openstreetmap\.org/, (route) => route.fulfill({ contentType: "image/png", body: TILE }));
  return calls;
}

export const status = (drawer: Locator) => drawer.getByTestId("situacao-do-mapa");
export const map = (drawer: Locator) => drawer.getByTestId("mapa-da-unidade");
export const streetType = (drawer: Locator) => drawer.getByRole("textbox", { name: "Tipo", exact: true });
export const MISSING_POINT = "Marque no mapa onde fica a unidade";

export async function openNewUnit(page: Page): Promise<Locator> {
  await signIn(page, "admin@rolim.test", "/painel/unidades");
  await page.getByRole("button", { name: "Nova unidade" }).click();
  const drawer = page.getByRole("dialog", { name: "Nova unidade" });
  await expect(status(drawer)).toHaveText("Digite o endereço ou toque no mapa para marcar a porta da unidade.");
  return drawer;
}

export async function chooseStreetType(page: Page, drawer: Locator, type: string) {
  await streetType(drawer).click();
  await page.getByRole("option", { name: type, exact: true }).click();
}

/** Toca no mapa num ponto longe do centro (fração da largura e da altura). */
export async function tapMap(drawer: Locator, x: number, y: number) {
  const container = drawer.locator(".leaflet-container");
  const box = await container.boundingBox();
  if (!box) throw new Error("mapa sem tamanho");
  await container.click({ position: { x: box.width * x, y: box.height * y } });
}

export async function useLocation(context: BrowserContext, where: { latitude: number; longitude: number }, accuracy: number) {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ ...where, accuracy });
}

/** Afasta o mapa `times` vezes pelo botão (o Leaflet ignora o clique durante a animação de 250 ms). */
export async function zoomOut(page: Page, drawer: Locator, times: number) {
  for (let i = 0; i < times; i += 1) {
    await drawer.getByRole("button", { name: "Afastar" }).click();
    await page.waitForTimeout(400);
  }
}

/** Opacidade calculada (a mira e a dica do teclado aparecem e somem por opacidade) */
export const opacityOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).opacity);

/** Deixa a página processar o que já chegou (duas pinturas). */
export async function letPageSettle(page: Page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

/** Duração de um clique comum */
export const CLICK_MS = 150;
/** O botão apertado desce 1 px (:active do Mantine): mais que isso é a tela andando */
export const PRESSED_NUDGE_PX = 1;
export const OFFER = "Levar o marcador para este endereço";
export const KEPT_MANUAL = "Achamos o endereço no mapa, mas o marcador continua onde você colocou.";
export const CONFIRM_SAVE = "Confira o marcador e toque em Salvar de novo.";
/**
 * O tempo de olhar o marcador antes do segundo Salvar. Um toque antes de 800 ms
 * (CONFIRM_LOOK_MS, useBuildingForm.ts) é o segundo de um toque duplo e não grava.
 */
export const LOOK_MS = 1000;
/** O tempo de ler a oferta antes de tocar nela: nos primeiros 500 ms (OFFER_ARM_MS, MapStatus.tsx) o toque não vale */
export const OFFER_READ_MS = 600;

export type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;
/** Fração da caixa (0,25 × 0,4: longe dos botões de zoom e da oferta "Levar o marcador…") */
export interface Spot {
  x: number;
  y: number;
}
export const MAP_SPOT: Spot = { x: 0.25, y: 0.4 };

/** Aperta o mouse no elemento (fração da caixa), confere `whilePressed` com a caixa de antes e solta. */
export async function holdClick(page: Page, target: Locator, whilePressed: (before: Box) => Promise<void>, at: Spot = { x: 0.5, y: 0.5 }) {
  await target.scrollIntoViewIfNeeded();
  const before = (await target.boundingBox())!;
  await page.mouse.move(before.x + before.width * at.x, before.y + before.height * at.y);
  await page.mouse.down();
  await whilePressed(before);
  await page.waitForTimeout(CLICK_MS);
  await page.mouse.up();
}

/**
 * Dedo de verdade no elemento (toque do CDP, só no Chromium): o `tap` do
 * Playwright solta na hora e não deixa a resposta chegar com o dedo na tela.
 */
export async function holdFinger(page: Page, target: Locator, whilePressed: (before: Box) => Promise<void>, at: Spot = { x: 0.5, y: 0.5 }) {
  await target.scrollIntoViewIfNeeded();
  const before = (await target.boundingBox())!;
  const point = { x: before.x + before.width * at.x, y: before.y + before.height * at.y };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await whilePressed(before);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** O marcador como a tela o mostra */
export async function pinOf(drawer: Locator) {
  const element = map(drawer);
  return { lat: await element.getAttribute("data-lat"), lng: await element.getAttribute("data-lng"), source: await element.getAttribute("data-source") };
}

/** O transform do painel do Leaflet: muda quando o mapa anda ou aproxima */
export const mapView = (drawer: Locator) => drawer.locator(".leaflet-map-pane").evaluate((el) => (el as HTMLElement).style.transform);

/**
 * Controle: fecha a gaveta, abre outra e marca no mesmo lugar de um mapa que
 * ninguém moveu (o mesmo centro e zoom do começo). Devolve esse ponto.
 */
export async function controlPin(page: Page, drawer: Locator, at: Spot, how: "mouse" | "finger") {
  await drawer.getByRole("button", { name: "Cancelar" }).click();
  await expect(drawer).toBeHidden();
  await page.getByRole("button", { name: "Nova unidade" }).click();
  const fresh = page.getByRole("dialog", { name: "Nova unidade" });
  await expect(status(fresh)).toHaveText("Digite o endereço ou toque no mapa para marcar a porta da unidade.");
  // A gaveta desliza ao abrir: o clique no meio do deslize não cai no mapa
  await waitForSettled(page);
  const container = fresh.locator(".leaflet-container");
  if (how === "mouse") await holdClick(page, container, async () => undefined, at);
  else await holdFinger(page, container, async () => undefined, at);
  await expect(map(fresh)).toHaveAttribute("data-source", "manual");
  return pinOf(fresh);
}

import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  chooseStreetType,
  CONFIRM_SAVE,
  CURITIBA_LAT,
  KEPT_MANUAL,
  letPageSettle,
  LOOK_MS,
  map,
  mockServices,
  OFFER,
  OFFER_READ_MS,
  openNewUnit,
  pinOf,
  status,
  tapMap,
  type Spot,
} from "./unidadesMock";

// Duplo clique e toque duplo: o segundo não é uma escolha. A oferta "Levar o
// marcador…" que aparece entre os dois cliques no mapa não leva o marcador da
// pessoa para o meio da rua, o segundo clique num botão que some não marca no
// mapa, e o segundo toque no Salvar não grava o ponto que o primeiro pediu
// para conferir (o Safari dá detail 1 aos dois toques).
test.use({ serviceWorkers: "block" });

/** Intervalo entre os dois cliques de um duplo clique de gente */
const DOUBLE_CLICK_GAP_MS = 110;
/** Intervalo entre os dois toques de um toque duplo */
const DOUBLE_TAP_GAP_MS = 150;
/** Toque duplo lento: o Chrome do celular já dá detail 1 ao segundo toque (conta até uns 440 ms) */
const SLOW_DOUBLE_TAP_GAP_MS = 550;
/** Faixa do alto do mapa onde a oferta flutua (à direita dos botões de zoom) */
const OFFER_BAND: Spot = { x: 0.85, y: 0.08 };
const MID_CURITIBA = "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade.";

interface Press {
  /** Onde o dedo ou o mouse desceu: "botão: <texto>", "mapa" ou a tag */
  on: string;
  /** O marcador naquele instante */
  pin: string;
}

/** Anota cada pointerdown (onde caiu e o marcador naquele instante): o teste sabe o que o segundo toque acertou. */
async function recordPresses(page: Page) {
  await page.evaluate(() => {
    const log: Press[] = [];
    Object.assign(window, { __presses: log });
    window.addEventListener(
      "pointerdown",
      (event) => {
        const target = event.target as Element;
        const button = target.closest("button");
        const pin = document.querySelector('[data-testid="mapa-da-unidade"]');
        const on = button ? `botão: ${button.textContent?.trim()}` : target.closest(".leaflet-container") ? "mapa" : target.tagName;
        log.push({ on, pin: `${pin?.getAttribute("data-source")} ${pin?.getAttribute("data-lat")},${pin?.getAttribute("data-lng")}` });
      },
      true,
    );
  });
}

const presses = (page: Page) => page.evaluate(() => (window as unknown as { __presses: Press[] }).__presses);
const pinText = async (drawer: Locator) => {
  const pin = await pinOf(drawer);
  return `${pin.source} ${pin.lat},${pin.lng}`;
};

/** Duplo clique (mouse) ou toque duplo (dedo) no mesmo ponto da tela, como a mão faz: sem seguir o que se mexeu. */
async function doublePress(page: Page, at: { x: number; y: number }, touch: boolean) {
  if (touch) {
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(DOUBLE_TAP_GAP_MS);
    await page.touchscreen.tap(at.x, at.y);
    return;
  }
  await page.mouse.click(at.x, at.y, { delay: 60 });
  await page.waitForTimeout(DOUBLE_CLICK_GAP_MS);
  await page.mouse.down({ clickCount: 2 });
  await page.waitForTimeout(60);
  await page.mouse.up({ clickCount: 2 });
}

/** Ponto da tela numa fração da caixa do elemento (já à vista) */
async function spotOn(target: Locator, at: Spot) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width * at.x, y: box.y + box.height * at.y };
}

test("duplo clique (ou toque duplo) no alto do mapa enquanto a busca responde: a oferta aparece entre os dois e o segundo não a aceita", async ({ page }, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  // Sem a animação, o mapa centraliza o ponto marcado na hora: o que muda depois é só o que o segundo toque fez
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const offer = drawer.getByRole("button", { name: OFFER });

  await tapMap(drawer, 0.5, 0.5);
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await drawer.getByLabel("Logradouro").fill("Av. Curitiba"); // sem sair do campo
  const spot = await spotOn(drawer.locator(".leaflet-container"), OFFER_BAND);
  await recordPresses(page);
  await doublePress(page, spot, touch);
  await letPageSettle(page);

  // O primeiro marcou o ponto e tirou o foco do campo; a oferta entrou e o segundo caiu nela
  const [first, second] = await presses(page);
  expect(first.on).toBe("mapa");
  expect(second.on).toBe(`botão: ${OFFER}`);
  // Antes, o segundo a aceitava e o marcador ia para o meio da Avenida Curitiba, a 0,6–1,5 km
  expect(await pinText(drawer)).toBe(second.pin);
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await expect(map(drawer)).not.toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(status(drawer)).toHaveText(KEPT_MANUAL);
  await expect(offer).toBeVisible();

  // A oferta continua valendo para quem a escolhe depois de lê-la
  await page.waitForTimeout(OFFER_READ_MS);
  if (touch) await offer.tap();
  else await offer.click();
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(map(drawer)).toHaveAttribute("data-source", "search");
});

test("duplo clique (ou toque duplo) no próprio “Levar o marcador…”: leva o marcador uma vez e o segundo não marca no mapa", async ({ page }, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");
  const offer = drawer.getByRole("button", { name: OFFER });

  await tapMap(drawer, 0.25, 0.6);
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await chooseStreetType(page, drawer, "Avenida");
  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(offer).toBeVisible();
  await page.waitForTimeout(OFFER_READ_MS); // ela lê a oferta
  // O mapa inteiro à vista: a gaveta não rola quando o marcador chega, e o segundo toque cai logo abaixo do botão
  await drawer.locator(".leaflet-container").scrollIntoViewIfNeeded();
  const spot = await spotOn(offer, { x: 0.5, y: 0.5 });
  await recordPresses(page);
  await doublePress(page, spot, touch);
  await letPageSettle(page);

  // O botão sumiu no primeiro; o segundo caiu no mapa, logo abaixo dele
  const [first, second] = await presses(page);
  expect(first.on).toBe(`botão: ${OFFER}`);
  expect(second.on).toBe("mapa");
  // Antes, o segundo marcava ali (uns 100 m ao norte da rua) e a frase virava "colocado por você"
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(map(drawer)).toHaveAttribute("data-source", "search");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
});

for (const gap of [DOUBLE_TAP_GAP_MS, SLOW_DOUBLE_TAP_GAP_MS]) {
  test(`toque duplo no Salvar (${gap} ms entre os toques) com a resposta guardada: o primeiro para para conferir e o segundo não grava`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.use.hasTouch !== true, "toque duplo só no celular (o duplo clique está em unidades-espera.spec.ts)");
    // Tela alta: o Salvar não sai do lugar quando a gaveta mostra o mapa, e o segundo toque o acerta
    await page.setViewportSize({ width: 430, height: 932 });
    await mockServices(page);
    const drawer = await openNewUnit(page);
    const name = `Toque duplo ${gap} ${Date.now()}`;
    const street = drawer.getByLabel("Logradouro");
    const save = drawer.getByRole("button", { name: "Salvar" });

    await drawer.getByLabel("Nome").fill(name);
    await drawer.getByLabel("Ativa (aparece no app)").uncheck();
    await chooseStreetType(page, drawer, "Avenida");
    await street.fill("Curitiba");
    await street.press("Enter");
    await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
    await street.fill("Inexistente");
    await street.press("Enter");
    await expect(map(drawer)).not.toHaveAttribute("data-lat");
    await street.fill("Curitiba"); // já procurada: a resposta volta no primeiro toque

    const spot = await spotOn(save, { x: 0.5, y: 0.5 });
    await recordPresses(page);
    // Chrome: com 150 ms o segundo toque é detail 2; com 550 ms (e no Safari, sempre) é detail 1
    await page.touchscreen.tap(spot.x, spot.y);
    await page.waitForTimeout(gap);
    await page.touchscreen.tap(spot.x, spot.y);

    await expect(status(drawer)).toHaveText(`${MID_CURITIBA} ${CONFIRM_SAVE}`);
    expect((await presses(page)).map((press) => press.on)).toEqual(["botão: Salvar", "botão: Salvar"]);
    // Um envio com o ponto já lá gravaria em menos de meio segundo; é também o tempo de olhar o marcador
    await page.waitForTimeout(LOOK_MS);
    await expect(page.getByText("Unidade salva.")).toHaveCount(0);
    await expect(drawer).toBeVisible();
    await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);
    if (gap !== DOUBLE_TAP_GAP_MS) return;

    // Conferido: um toque depois grava
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(page.getByText("Unidade salva.")).toBeVisible();
    await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba");
  });
}

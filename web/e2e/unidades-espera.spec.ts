import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  chooseStreetType,
  CONFIRM_SAVE,
  controlPin,
  CURITIBA_LAT,
  holdClick,
  holdFinger,
  KEPT_MANUAL,
  letPageSettle,
  LOOK_MS,
  map,
  MAP_SPOT,
  mapView,
  mockServices,
  OFFER,
  openNewUnit,
  pinOf,
  PRESSED_NUDGE_PX,
  status,
  type Box,
} from "./unidadesMock";

// O Salvar esperando a busca e a pessoa apertando outra coisa nesse meio-tempo
// (o mapa, o marcador, o Cancelar): a resposta espera o fim desse toque, nada
// muda debaixo do dedo, e um toque dela no mapa durante a espera não fecha a
// gaveta (ela confere e salva de novo). E o segundo clique de um duplo clique
// no Salvar não grava o ponto que o primeiro pediu para conferir.
test.use({ serviceWorkers: "block" });

/** Resposta lenta o bastante para a pessoa apertar algo enquanto o Salvar espera */
const SLOW_ANSWER_MS = 800;

/** Abre a gaveta com uma unidade de teste (inativa) e a rua digitada, sem sair do campo */
async function newUnitWithStreet(page: Page, street: string, name: string) {
  const drawer = await openNewUnit(page);
  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Logradouro").fill(street);
  return drawer;
}

/** O mapa parou de andar (o deslocamento até o marcador da busca é animado) */
async function expectMapStill(page: Page, drawer: Locator) {
  await expect
    .poll(async () => {
      const view = await mapView(drawer);
      await letPageSettle(page);
      return view === (await mapView(drawer));
    })
    .toBe(true);
}

/** Com o botão ainda apertado e a resposta já chegada: nada mudou no mapa nem na tela */
async function expectStillUnderPress(page: Page, drawer: Locator, answered: () => number, before: Box, viewBefore: string) {
  await expect.poll(answered).toBeGreaterThan(0);
  await letPageSettle(page);
  const container = drawer.locator(".leaflet-container");
  expect((await container.boundingBox())!.y).toBe(before.y);
  expect(await mapView(drawer)).toBe(viewBefore);
  await expect(map(drawer)).not.toHaveAttribute("data-lat");
  await expect(status(drawer)).toHaveAttribute("data-kind", "searching");
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
]) {
  test(`Salvar esperando a busca e o mapa apertado quando ela chega (${viewport.width}×${viewport.height}): o mapa não anda, o ponto é o do clique e o Salvar pede para conferir`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
    await page.setViewportSize(viewport);
    const calls = await mockServices(page, { searchDelay: SLOW_ANSWER_MS });
    const drawer = await newUnitWithStreet(page, "Av. Curitiba 4447", `Mapa na espera ${Date.now()}`);
    const save = drawer.getByRole("button", { name: "Salvar" });
    const container = drawer.locator(".leaflet-container");

    await save.click();
    await expect(save).toHaveAttribute("aria-busy", "true");
    await container.scrollIntoViewIfNeeded();
    const viewBefore = await mapView(drawer);
    await holdClick(page, container, (before) => expectStillUnderPress(page, drawer, () => calls.answered.length, before, viewBefore), MAP_SPOT);

    // O clique marcou o ponto dela; a resposta entrou depois (só a oferta) e a gaveta não fechou
    await expect(status(drawer)).toHaveText(`${KEPT_MANUAL} ${CONFIRM_SAVE}`);
    await expect(drawer.getByRole("button", { name: OFFER })).toBeVisible();
    await expect(save).not.toHaveAttribute("aria-busy");
    const pressed = await pinOf(drawer);
    expect(pressed.source).toBe("manual");
    // Antes, o mapa ia para a Avenida Curitiba no meio do clique e o ponto caía a 1,3 km
    expect(await controlPin(page, drawer, MAP_SPOT, "mouse")).toEqual(pressed);
  });
}

test("celular: Salvar esperando a busca e o dedo no mapa quando ela chega: o mapa não anda e o ponto é o do toque", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.use.hasTouch !== true, "dedo segurado pelo CDP só no Chromium do celular");
  const calls = await mockServices(page, { searchDelay: SLOW_ANSWER_MS });
  const drawer = await newUnitWithStreet(page, "Av. Curitiba 4447", `Dedo na espera ${Date.now()}`);
  const save = drawer.getByRole("button", { name: "Salvar" });
  const container = drawer.locator(".leaflet-container");

  await save.tap();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await container.scrollIntoViewIfNeeded();
  const viewBefore = await mapView(drawer);
  await holdFinger(page, container, (before) => expectStillUnderPress(page, drawer, () => calls.answered.length, before, viewBefore), MAP_SPOT);

  await expect(status(drawer)).toHaveText(`${KEPT_MANUAL} ${CONFIRM_SAVE}`);
  const pressed = await pinOf(drawer);
  expect(pressed.source).toBe("manual");
  expect(await controlPin(page, drawer, MAP_SPOT, "finger")).toEqual(pressed);
});

test("Salvar esperando a busca e o marcador arrastado quando ela chega: o marcador não some nem pula no meio do arraste", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  const calls = await mockServices(page, { delays: { inexistente: SLOW_ANSWER_MS } });
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");
  const marker = drawer.locator(".leaflet-marker-icon");

  // Marcador posto pela busca, que a próxima busca ainda pode mover (ou tirar, se não achar)
  await street.fill("Av. Curitiba");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expectMapStill(page, drawer);
  await street.fill("Av. Inexistente");
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await holdClick(page, marker, async (before) => {
    const center = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
    for (let step = 1; step <= 6; step += 1) await page.mouse.move(center.x + 10 * step, center.y + 4 * step);
    // "Não achamos" (com e sem o tipo) chegou no meio do arraste: o marcador continua na mão dela
    await expect.poll(() => calls.answered).toContain("Inexistente");
    await letPageSettle(page);
    await expect(marker).toHaveCount(1);
    await expect(map(drawer)).toHaveAttribute("data-source", "search");
    await expect(status(drawer)).toHaveAttribute("data-kind", "searching");
  });
  // Solto: o ponto é o do arraste, e o Salvar pede para conferir
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await expect(status(drawer)).toHaveText(`Não achamos esse endereço no mapa. O marcador continua onde está. ${CONFIRM_SAVE}`);
  await expect(map(drawer)).not.toHaveAttribute("data-lat", CURITIBA_LAT);
});

test("farmácia a 1366×768: Salvar esperando a busca e o Cancelar apertado quando ela chega: a tela não rola e a gaveta fecha", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  await page.setViewportSize({ width: 1366, height: 768 });
  const calls = await mockServices(page, { searchDelay: SLOW_ANSWER_MS });
  const name = `Cancelar na espera ${Date.now()}`;
  const drawer = await openNewUnit(page);
  await drawer.getByText("Farmácia", { exact: true }).click();
  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Logradouro").fill("Av. Curitiba 4447");
  const save = drawer.getByRole("button", { name: "Salvar" });
  const cancel = drawer.getByRole("button", { name: "Cancelar" });

  await save.click();
  await expect(save).toHaveAttribute("aria-busy", "true");
  await holdClick(page, cancel, async (before) => {
    await expect.poll(() => calls.answered.length).toBeGreaterThan(0);
    await letPageSettle(page);
    // Antes, o marcador chegava e a gaveta rolava até o mapa: o Cancelar descia 103 px e o clique se perdia
    await expect(map(drawer)).not.toHaveAttribute("data-lat");
    expect(Math.abs((await cancel.boundingBox())!.y - before.y)).toBeLessThanOrEqual(PRESSED_NUDGE_PX);
  });
  await expect(drawer).toBeHidden();
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);
});

/** Duplo clique de gente (70 ms apertado, 110 ms entre os cliques) ou toque duplo no celular */
async function doubleClick(page: Page, target: Locator, touch: boolean) {
  if (touch) {
    await target.tap();
    await page.waitForTimeout(110);
    await target.tap();
    return;
  }
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ clickCount: 1 });
  await page.waitForTimeout(70);
  await page.mouse.up({ clickCount: 1 });
  await page.waitForTimeout(110);
  await page.mouse.down({ clickCount: 2 });
  await page.waitForTimeout(70);
  await page.mouse.up({ clickCount: 2 });
}

test("duplo clique no Salvar com a resposta guardada: o primeiro clique para para conferir e o segundo não grava", async ({ page, browserName }, testInfo) => {
  const touch = testInfo.project.use.hasTouch === true;
  // O tap() do Playwright espera a gaveta parar de rolar até o mapa antes do segundo toque: no
  // iPhone ele chega tarde. O toque duplo no mesmo ponto da tela fica em unidades-duplo.spec.ts
  test.skip(touch && browserName !== "chromium", "toque duplo pelo tap() só no Chrome do celular");
  await mockServices(page);
  const name = `Duplo clique ${Date.now()}`;
  const drawer = await newUnitWithStreet(page, "", name);
  const street = drawer.getByLabel("Logradouro");
  const save = drawer.getByRole("button", { name: "Salvar" });

  await chooseStreetType(page, drawer, "Avenida");
  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await street.fill("Inexistente");
  await street.press("Enter");
  await expect(map(drawer)).not.toHaveAttribute("data-lat");
  await street.fill("Curitiba"); // já procurada: a resposta volta no primeiro clique

  await doubleClick(page, save, touch);

  await expect(status(drawer)).toHaveText(`Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade. ${CONFIRM_SAVE}`);
  await expect(save).not.toHaveAttribute("aria-busy");
  // O segundo clique também não caiu em outro controle (a gaveta pode rolar até o mapa)
  await expect(drawer.getByLabel("Ativa (aparece no app)")).not.toBeChecked();
  // Um envio com o ponto já lá gravaria em menos de meio segundo (o emulador responde na hora);
  // é também o tempo de ela olhar o marcador
  await page.waitForTimeout(LOOK_MS);
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await expect(drawer).toBeVisible();

  // Conferido: um clique depois grava
  if (touch) await save.tap();
  else await save.click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba");
});

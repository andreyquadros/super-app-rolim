import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  chooseStreetType,
  CONFIRM_SAVE,
  CURITIBA_LAT,
  letPageSettle,
  LOOK_MS,
  map,
  mockServices,
  NORTE_SUL_LAT,
  openNewUnit,
  PRESSED_NUDGE_PX,
  status,
} from "./unidadesMock";

// Salvar com um marcador que a pessoa ainda não viu (decisão B): a busca que
// responde durante a espera, a resposta já guardada que move o marcador no
// toque do Salvar e o clique que não pode se perder quando a frase do mapa cresce.
test.use({ serviceWorkers: "block" });

const MID_CURITIBA = "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade.";

test("Salvar logo depois de digitar: a busca leva o marcador, nada é gravado; o segundo Salvar grava", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Conferir marcador ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Número").fill("55");
  await drawer.getByLabel("Logradouro").fill("Norte"); // sem sair do campo
  await save.click();
  // "Norte" acha a Avenida Norte Sul (nome parecido): a pessoa ainda não viu esse ponto
  await expect(status(drawer)).toHaveText(
    "No mapa, o nome mais parecido é “Avenida Norte Sul”: confira o nome da rua. Marcador aproximado: arraste até a porta da unidade. Confira o marcador e toque em Salvar de novo.",
  );
  await expect(map(drawer)).toHaveAttribute("data-lat", NORTE_SUL_LAT);
  await expect(drawer.locator(".leaflet-container")).toBeFocused();
  await expect(status(drawer)).toBeInViewport();
  await expect(drawer.locator(".leaflet-marker-icon")).toBeInViewport();
  await expect(save).not.toHaveAttribute("aria-busy", "true");
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);

  // Conferido (ela olha o marcador): o segundo Salvar grava o ponto que está no mapa, sem procurar de novo
  await page.waitForTimeout(LOOK_MS);
  await save.click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Rua Norte, 55");
  expect(calls.search.map((s) => s.street)).toEqual(["55 Rua Norte", "55 Norte"]);
});

/** Toque no celular, clique no computador: como a pessoa aperta, sem levar o foco antes */
async function press(button: Locator, hasTouch: boolean | undefined) {
  if (hasTouch) await button.tap();
  else await button.click();
}

test("resposta já guardada que move o marcador no toque do Salvar: nada é gravado; o segundo Salvar grava", async ({ page }, testInfo) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Resposta guardada ${Date.now()}`;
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
  await expect(status(drawer)).toHaveText("Não achamos esse endereço no mapa. O marcador do endereço anterior saiu do mapa. Toque no mapa para marcar o local.");
  await expect(map(drawer)).not.toHaveAttribute("data-lat");

  // De volta à Curitiba, já procurada: sair do campo (no toque do Salvar) põe o marcador na hora
  await street.fill("Curitiba");
  await press(save, testInfo.project.use.hasTouch);
  await expect(status(drawer)).toHaveText(`${MID_CURITIBA} Confira o marcador e toque em Salvar de novo.`);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);

  // Ela olha o marcador e toca de novo (não um toque duplo)
  await page.waitForTimeout(LOOK_MS);
  await press(save, testInfo.project.use.hasTouch);
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba");
  // A Curitiba da volta veio da memória (sem tipo, a "Inexistente" também foi procurada)
  expect(calls.search.map((s) => s.street)).toEqual(["Avenida Curitiba", "Avenida Inexistente", "Inexistente"]);
});

test("Salvar apertado enquanto a primeira resposta chega: nada muda debaixo do mouse e o Salvar pede para conferir", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  await page.setViewportSize({ width: 1366, height: 768 });
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Clique segurado ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Logradouro").fill("Av. Curitiba 4447"); // sem sair do campo
  await save.scrollIntoViewIfNeeded();
  const before = await save.boundingBox();
  // Um clique comum (120 ms): o mouse desce, o campo sai de foco e a busca responde antes de o mouse subir
  await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
  await page.mouse.down();
  // A busca respondeu com o mouse ainda apertado: a resposta espera o fim do clique
  await expect.poll(() => calls.answered.length).toBeGreaterThan(0);
  await letPageSettle(page);
  await expect(status(drawer)).toHaveText("Digite o endereço ou toque no mapa para marcar a porta da unidade.");
  await expect(map(drawer)).not.toHaveAttribute("data-lat");
  // O botão afunda 1 px ao ser apertado (estilo do Mantine): mais que isso seria a tela andando
  expect(Math.abs((await save.boundingBox())!.y - before!.y)).toBeLessThanOrEqual(PRESSED_NUDGE_PX);
  await page.mouse.up();
  // O clique valeu: o marcador chegou depois dele e o Salvar pede para conferir
  await expect(status(drawer)).toHaveText(`${MID_CURITIBA} Confira o marcador e toque em Salvar de novo.`);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);
});

test("teclado: Enter no Salvar para conferir; Enter de novo (o foco está no mapa) não troca o aviso nem grava", async ({ page }) => {
  await mockServices(page, { searchDelay: 500 });
  const drawer = await openNewUnit(page);
  const name = `Teclado conferir ${Date.now()}`;
  const closeName = /“Avenida Norte Sul”: confira o nome da rua\..* Confira o marcador e toque em Salvar de novo\.$/;

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Número").fill("55");
  await drawer.getByLabel("Logradouro").fill("Norte"); // sem sair do campo
  await drawer.getByRole("button", { name: "Salvar" }).focus();
  await page.keyboard.press("Enter");
  await expect(status(drawer)).toHaveText(closeName);
  await expect(drawer.locator(".leaflet-container")).toBeFocused();

  // O marcador já está no centro do mapa: Enter ("marcar o centro") não muda nada
  await page.keyboard.press("Enter");
  await letPageSettle(page);
  await expect(status(drawer)).toHaveText(closeName);
  await expect(map(drawer)).toHaveAttribute("data-source", "search");
  await expect(map(drawer)).toHaveAttribute("data-lat", NORTE_SUL_LAT);
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);
});

/** Aperta e solta num ponto fixo da tela (mouse ou dedo), sem esperar nada antes: o toque cai onde ela mirou. */
async function pressAt(page: Page, at: { x: number; y: number }, hasTouch: boolean | undefined) {
  if (hasTouch) {
    await page.touchscreen.tap(at.x, at.y);
    return;
  }
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
}

/** Onde cai o próximo toque e onde estava o marcador nessa hora (gravado na página, sem atraso). */
async function recordNextPress(page: Page) {
  await page.evaluate(() => {
    window.addEventListener(
      "pointerdown",
      (event) => {
        const pin = document.querySelector('[data-testid="mapa-da-unidade"]');
        const on = (event.target as Element).closest("button")?.textContent?.trim() ?? (event.target as Element).tagName;
        Object.assign(window, { __press: { on, lat: pin?.getAttribute("data-lat") ?? null } });
      },
      { capture: true, once: true },
    );
  });
}

/** Quantas vezes o formulário foi enviado (o Salvar tocado, o Enter) */
async function countSubmits(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, { __submits: 0 });
    document.addEventListener("submit", () => Object.assign(window, { __submits: (window as unknown as { __submits: number }).__submits + 1 }), true);
  });
  return () => page.evaluate(() => (window as unknown as { __submits: number }).__submits);
}

test("a busca leva o marcador um instante antes do toque no Salvar: o ponto não passa por visto e o Salvar pede para conferir", async ({ page }, testInfo) => {
  await mockServices(page, { delays: { curitiba: 900 } });
  const drawer = await openNewUnit(page);
  const name = `Resposta antes do toque ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });
  const hasTouch = testInfo.project.use.hasTouch;

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Logradouro").fill("Av. Curitiba");
  await save.scrollIntoViewIfNeeded();
  const box = (await save.boundingBox())!;
  // A chave "Ativa", logo acima do Salvar: o Logradouro sai de foco e a busca começa
  await press(drawer.getByLabel("Ativa (aparece no app)"), hasTouch);
  await recordNextPress(page);
  // O marcador acabou de chegar na tela: o toque no Salvar vem logo em seguida
  await expect.poll(() => map(drawer).getAttribute("data-lat"), { intervals: [5], timeout: 5000 }).toBe(CURITIBA_LAT);
  await pressAt(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, hasTouch);
  await expect(status(drawer)).toHaveText(`${MID_CURITIBA} ${CONFIRM_SAVE}`);
  // O toque caiu no Salvar com o marcador já na Curitiba: antes, isso gravava um ponto que ela não tinha visto
  expect(await page.evaluate(() => (window as unknown as { __press: unknown }).__press)).toEqual({ on: "Salvar", lat: CURITIBA_LAT });
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);

  // Conferido: o segundo Salvar grava
  await page.waitForTimeout(LOOK_MS);
  await press(save, hasTouch);
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba");
});

test("Salvar apertado e arrastado para fora (não enviou); o Enter segundos depois grava o marcador que ela já viu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  const calls = await mockServices(page, { searchDelay: 300 });
  const drawer = await openNewUnit(page);
  const name = `Arrastado para fora ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });
  const submits = await countSubmits(page);

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Logradouro").fill("Av. Curitiba 4447"); // sem sair do campo
  await save.scrollIntoViewIfNeeded();
  const box = (await save.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(() => calls.answered.length).toBeGreaterThan(0);
  // Desistiu: arrasta para fora do botão e solta (nada é enviado)
  await page.mouse.move(box.x + box.width / 2, box.y - 120, { steps: 4 });
  await page.mouse.up();
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await letPageSettle(page);
  expect(await submits()).toBe(0);
  await expect(status(drawer)).toHaveText(MID_CURITIBA);

  // Ela olha o marcador e grava pelo teclado: o toque de antes não conta mais
  await page.waitForTimeout(LOOK_MS);
  await drawer.getByLabel("Horário de funcionamento").press("Enter");
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  expect(await submits()).toBe(1);
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba, 4447");
});

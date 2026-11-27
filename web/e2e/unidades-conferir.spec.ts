import { expect, test, type Locator } from "@playwright/test";
import { chooseStreetType, CURITIBA_LAT, letPageSettle, map, mockServices, NORTE_SUL_LAT, openNewUnit, status } from "./unidadesMock";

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

  // Conferido: o segundo Salvar grava o ponto que está no mapa, sem procurar de novo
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

  await press(save, testInfo.project.use.hasTouch);
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba");
  // A Curitiba da volta veio da memória (sem tipo, a "Inexistente" também foi procurada)
  expect(calls.search.map((s) => s.street)).toEqual(["Avenida Curitiba", "Avenida Inexistente", "Inexistente"]);
});

test("Salvar apertado enquanto a primeira resposta chega: o botão não sai de baixo do mouse e o Salvar pede para conferir", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockServices(page);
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
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await page.waitForTimeout(120);
  await page.mouse.up();
  // A frase de duas linhas cabe no lugar reservado: o Salvar não desceu e o clique valeu
  expect((await save.boundingBox())!.y).toBe(before!.y);
  await expect(status(drawer)).toHaveText(`${MID_CURITIBA} Confira o marcador e toque em Salvar de novo.`);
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

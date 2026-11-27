import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForSettled } from "./helpers";
import {
  chooseStreetType,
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
  NORTE_SUL_LAT,
  OFFER,
  openNewUnit,
  pinOf,
  PRESSED_NUDGE_PX,
  status,
  streetType,
  tapMap,
} from "./unidadesMock";

// Nada muda debaixo do dedo: o toque no Salvar ou no mapa tira o foco do campo
// do endereço e dispara a busca. A resposta que chega com o botão ainda
// apertado espera o fim do clique; antes, o "Levar o marcador…" ou uma frase
// maior empurrava o Salvar (o clique se perdia) ou o mapa (o ponto caía longe).
test.use({ serviceWorkers: "block" });

/** Intervalo entre os dois cliques de um duplo clique de gente */
const DOUBLE_CLICK_GAP_MS = 110;

test("marcador posto à mão e resposta guardada no clique do Salvar: o botão não desce e o primeiro clique grava", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  await page.setViewportSize({ width: 1366, height: 768 });
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Clique com oferta ${Date.now()}`;
  const street = drawer.getByLabel("Logradouro");
  const save = drawer.getByRole("button", { name: "Salvar" });
  const offer = drawer.getByRole("button", { name: OFFER });

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await chooseStreetType(page, drawer, "Avenida");
  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await tapMap(drawer, 0.25, 0.4);
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await street.fill("Inexistente");
  await street.press("Enter");
  await expect(status(drawer)).toContainText("Não achamos esse endereço no mapa.");
  const searches = calls.search.length;

  // De volta à Curitiba, já procurada: a resposta guardada chega no instante do clique
  await street.fill("Curitiba");
  await holdClick(page, save, async (before) => {
    await letPageSettle(page);
    // Com o mouse apertado, nada aparece acima do Salvar e ele não sai do lugar
    await expect(offer).toHaveCount(0);
    // O botão afunda 1 px ao ser apertado (estilo do Mantine): mais que isso seria a tela andando
    expect(Math.abs((await save.boundingBox())!.y - before.y)).toBeLessThanOrEqual(PRESSED_NUDGE_PX);
  });
  // O marcador é da pessoa: o primeiro clique grava, sem pedir para conferir
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba");
  expect(calls.search.length).toBe(searches);
});

test("toque no mapa enquanto a busca responde: o mapa não se mexe debaixo do mouse e o ponto fica onde foi tocado", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const container = drawer.locator(".leaflet-container");

  await drawer.getByLabel("Logradouro").fill("Av. Curitiba"); // sem sair do campo
  await container.scrollIntoViewIfNeeded();
  const viewBefore = await mapView(drawer);
  await holdClick(
    page,
    container,
    async (before) => {
      // A busca respondeu com o mouse ainda apertado
      await expect.poll(() => calls.answered.length).toBeGreaterThan(0);
      await letPageSettle(page);
      expect((await container.boundingBox())!.y).toBe(before.y);
      expect(await mapView(drawer)).toBe(viewBefore);
      await expect(status(drawer)).toHaveText("Digite o endereço ou toque no mapa para marcar a porta da unidade.");
    },
    MAP_SPOT,
  );
  // O clique marcou o ponto da pessoa; a busca, depois dele, só oferece levar o marcador
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await expect(status(drawer)).toHaveText(KEPT_MANUAL);
  await expect(drawer.getByRole("button", { name: OFFER })).toBeVisible();
  await expect(map(drawer)).not.toHaveAttribute("data-lat", CURITIBA_LAT);
});

test("celular: resposta guardada com a frase longa do nome parecido no toque do Salvar: o toque vale e pede para conferir", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch !== true, "toque só no celular");
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Toque frase longa ${Date.now()}`;
  const street = drawer.getByLabel("Logradouro");
  const save = drawer.getByRole("button", { name: "Salvar" });
  const closeName = /“Avenida Norte Sul”: confira o nome da rua\..* Confira o marcador e toque em Salvar de novo\.$/;

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await chooseStreetType(page, drawer, "Avenida");
  await street.fill("Norte");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", NORTE_SUL_LAT);
  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);

  // "Norte" já foi procurada: a resposta volta no toque, com a frase de três linhas
  await street.fill("Norte");
  await save.tap();
  await expect(status(drawer)).toHaveText(closeName);
  await expect(map(drawer)).toHaveAttribute("data-lat", NORTE_SUL_LAT);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);

  // Ela olha o marcador e toca de novo (não um toque duplo)
  await page.waitForTimeout(LOOK_MS);
  await save.tap();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Norte");
});

/**
 * Duplo clique no mapa com o marcador à mão e a rua digitada (sem sair do campo):
 * o primeiro clique tira o foco do campo e a resposta entra logo depois dele.
 * `between` espera a resposta entrar; devolve o ponto do segundo clique.
 */
async function doubleClickMap(page: Page, drawer: Locator, street: string, between: () => Promise<void>) {
  const container = drawer.locator(".leaflet-container");
  await tapMap(drawer, 0.5, 0.5);
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await drawer.getByLabel("Logradouro").fill(street);
  await container.scrollIntoViewIfNeeded();
  const before = (await container.boundingBox())!;
  const spot = { x: before.x + before.width * 0.25, y: before.y + before.height * 0.6 };
  await page.mouse.click(spot.x, spot.y, { delay: 60 });
  await between();
  // O mapa não desceu entre os dois cliques
  expect((await container.boundingBox())!.y).toBe(before.y);
  await page.waitForTimeout(DOUBLE_CLICK_GAP_MS);
  await page.mouse.down({ clickCount: 2 });
  await page.waitForTimeout(60);
  await page.mouse.up({ clickCount: 2 });
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
  return pinOf(drawer);
}

test("duplo clique no mapa com o marcador à mão enquanto a busca responde: a oferta aparece sem empurrar o mapa e o segundo clique cai onde ela mirou", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  await page.setViewportSize({ width: 1366, height: 768 });
  // Sem a animação, o mapa centraliza cada ponto marcado na hora: o segundo clique cai num lugar previsível
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const offer = drawer.getByRole("button", { name: OFFER });
  const pressed = await doubleClickMap(page, drawer, "Av. Curitiba", () => expect(offer).toBeVisible());

  // Controle: a mesma coisa com uma rua que o mapa não acha (nada aparece entre os cliques)
  await drawer.getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { name: "Nova unidade" }).click();
  const fresh = page.getByRole("dialog", { name: "Nova unidade" });
  await waitForSettled(page);
  const notFound = "Não achamos esse endereço no mapa. O marcador continua onde está.";
  const control = await doubleClickMap(page, fresh, "Av. Inexistente", () => expect(status(fresh)).toHaveText(notFound));
  // Antes, a oferta entrava acima do mapa e o segundo clique marcava 44 px (cerca de 100 m) abaixo
  expect(pressed).toEqual(control);
});

test("celular: resposta de uma rua que já mudou chega com o dedo na tela: descartada, e a busca nova termina", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.use.hasTouch !== true, "dedo segurado pelo CDP só no Chromium do celular");
  const calls = await mockServices(page);
  // A resposta sem tipo de "Curitiba" (que troca o Tipo para Avenida) só sai quando o teste mandar
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const held: string[] = [];
  await page.route("https://nominatim.openstreetmap.org/search**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("street") !== "Curitiba") return route.fallback();
    held.push("pedida");
    await gate;
    await route.fulfill({ json: [{ lat: "-11.7183493", lon: "-61.7782742", category: "highway", type: "residential", place_rank: 26, name: "Avenida Curitiba", address: { road: "Avenida Curitiba", city: "Rolim de Moura" } }] });
    held.push("respondida");
  });
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");

  await street.fill("Curitiba"); // Tipo "Rua", o padrão (não escolhido)
  await street.press("Enter");
  await street.fill("Norte"); // sem sair do campo
  await expect.poll(() => held).toEqual(["pedida"]);
  // Dedo no Número: a resposta da Curitiba chega com ele na tela; ao soltar, o Logradouro sai de foco e procura "Norte"
  await holdFinger(page, drawer.getByLabel("Número"), async () => {
    release();
    await expect.poll(() => held).toEqual(["pedida", "respondida"]);
    await letPageSettle(page);
  });
  // A resposta velha não troca o Tipo nem cancela a busca nova: a linha do mapa não fica em "Procurando…"
  await expect(map(drawer)).toHaveAttribute("data-lat", NORTE_SUL_LAT);
  await expect(status(drawer)).not.toHaveAttribute("data-kind", "searching");
  await expect(streetType(drawer)).toHaveValue("Rua");
  expect(calls.answered).toContain("Rua Norte");
});

test("CEP de fora da cidade respondendo com o mouse no Salvar: o aviso espera o fim do clique e o primeiro clique grava", async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  // O ViaCEP responde com o mouse já apertado no Salvar (no painel 1440×900, o CEP fica à vista acima dele)
  const calls = await mockServices(page, { cepDelay: 600 });
  const drawer = await openNewUnit(page);
  const name = `CEP no clique ${Date.now()}`;
  const street = drawer.getByLabel("Logradouro");
  const save = drawer.getByRole("button", { name: "Salvar" });
  const cepError = drawer.getByText("Este CEP é de Cidade de Teste/MT", { exact: false });

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await tapMap(drawer, 0.25, 0.4);
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await street.fill("Av. Curitiba 4447");
  await street.press("Enter");
  await expect(status(drawer)).toHaveText(KEPT_MANUAL);

  await drawer.getByLabel("CEP", { exact: true }).fill("78987000");
  await holdClick(page, save, async (before) => {
    await expect.poll(() => calls.cepAnswered).toEqual(["78987000"]);
    await letPageSettle(page);
    // Antes, o aviso entrava abaixo do CEP, o Salvar descia 23 px e o clique caía no vazio
    await expect(cepError).toHaveCount(0);
    expect(Math.abs((await save.boundingBox())!.y - before.y)).toBeLessThanOrEqual(PRESSED_NUDGE_PX);
  });
  // O aviso do CEP não impede de salvar (o marcador é da pessoa)
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba, 4447");
});

test("celular: dedo numa opção do Tipo quando a busca responde: nada rola debaixo dele e vale a opção tocada", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium" || testInfo.project.use.hasTouch !== true, "dedo segurado pelo CDP só no Chromium do celular");
  const calls = await mockServices(page, { searchDelay: 800 });
  const drawer = await openNewUnit(page);
  const avenue = page.getByRole("option", { name: "Avenida", exact: true });

  await drawer.getByLabel("Logradouro").fill("Curitiba"); // Tipo "Rua", o padrão
  // O toque no Tipo tira o foco do Logradouro: a busca começa e a lista (num portal, fora do formulário) abre
  await streetType(drawer).tap();
  await expect(avenue).toBeVisible();
  await holdFinger(page, avenue, async (before) => {
    // A rua achada sem o tipo chega com o dedo na opção
    await expect.poll(() => calls.answered).toContain("Curitiba");
    await letPageSettle(page);
    // Antes, o marcador ia para a Curitiba, a gaveta rolava até o mapa e o dedo soltava sobre "Linha"
    await expect(map(drawer)).not.toHaveAttribute("data-lat");
    expect(await avenue.boundingBox()).toEqual(before);
  });
  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
});


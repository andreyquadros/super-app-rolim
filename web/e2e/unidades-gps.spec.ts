import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  CACOAL,
  chooseStreetType,
  CLICK_MS,
  CONFIRM_SAVE,
  GPS,
  letPageSettle,
  LOOK_MS,
  map,
  MISSING_POINT,
  mockServices,
  openNewUnit,
  PRESSED_NUDGE_PX,
  status,
  streetType,
  tapMap,
  useLocation,
} from "./unidadesMock";

// "Usar minha localização" no cadastro de unidade (geolocalização simulada).
test.use({ serviceWorkers: "block" });

/** O aviso de useMyLocation.ts (HAND_WON) */
const HAND_WON = "Você marcou o ponto no mapa enquanto procurávamos: a localização do aparelho não foi usada.";

const gpsButton = (drawer: Locator) => drawer.getByRole("button", { name: "Usar minha localização" });

/** Pelo teclado (o Safari não põe o foco no botão tocado com o mouse) */
async function pressGps(drawer: Locator) {
  await gpsButton(drawer).focus();
  await gpsButton(drawer).press("Enter");
}

test("marca o ponto, preenche só os campos vazios e o foco fica no botão", async ({ page, context }) => {
  const calls = await mockServices(page);
  await useLocation(context, GPS, 20);
  const drawer = await openNewUnit(page);

  await drawer.getByLabel("Número").fill("99");
  await pressGps(drawer);
  // Campos preenchidos pelo mapa: a linha (lida pelo leitor de tela) pede para conferir
  await expect(status(drawer)).toHaveText("Marcador na sua localização atual. Endereço preenchido pelo mapa: confira a rua e o número.");
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await expect(map(drawer)).toHaveAttribute("data-lat", GPS.latitude.toFixed(6));
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("Norte Sul");
  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(drawer.getByLabel("Número")).toHaveValue("99"); // o que a pessoa digitou fica
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro");
  await expect(gpsButton(drawer)).toBeFocused();
  expect(calls.reverse).toBe(1);

  // O endereço veio do próprio ponto: sair do Logradouro não procura. Uma busca
  // trocaria a frase na hora ("Procurando…") e nunca mais voltaria a esta.
  const gpsText = await status(drawer).textContent();
  await drawer.getByLabel("Logradouro").focus();
  await drawer.getByLabel("Logradouro").press("Tab");
  await letPageSettle(page);
  await expect(status(drawer)).toHaveText(gpsText!);
  // Mudar o número procura (e o primeiro pedido é o do 100)
  await drawer.getByLabel("Número").fill("100");
  await drawer.getByLabel("Número").press("Tab");
  await expect.poll(() => calls.search.length).toBe(1);
  expect(calls.search[0].street).toBe("100 Avenida Norte Sul");
  await expect(map(drawer)).toHaveAttribute("data-source", "gps"); // a busca não move o ponto do GPS
});

test("a localização leva o marcador: o mapa entra na tela com o marcador e o botão à vista", async ({ page, context }, testInfo) => {
  // Janela do Chrome numa tela de 1366×768 (no celular, o tamanho do aparelho)
  if (testInfo.project.name === "painel") await page.setViewportSize({ width: 1366, height: 657 });
  await mockServices(page);
  await useLocation(context, GPS, 20);
  const drawer = await openNewUnit(page);

  await pressGps(drawer);
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await expect(drawer.locator(".leaflet-marker-icon")).toBeInViewport({ ratio: 1 });
  await expect(status(drawer)).toBeInViewport();
  await expect(gpsButton(drawer)).toBeInViewport();
});

test("toque de verdade no botão (o Safari põe o foco na gaveta, não no botão): o mapa entra na tela", async ({ page, context }, testInfo) => {
  if (testInfo.project.name === "painel") await page.setViewportSize({ width: 1366, height: 657 });
  await mockServices(page);
  await useLocation(context, GPS, 20);
  const drawer = await openNewUnit(page);

  if (testInfo.project.use.hasTouch) await gpsButton(drawer).tap();
  else await gpsButton(drawer).click();
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await expect(drawer.locator(".leaflet-marker-icon")).toBeInViewport({ ratio: 1 });
  await expect(status(drawer)).toBeInViewport({ ratio: 1 });
});

/** O aparelho demora `ms` para achar a localização (precisa de 15 m). */
async function slowLocation(page: Page, where: { latitude: number; longitude: number }, ms: number) {
  await page.addInitScript(
    ({ latitude, longitude, delay }) => {
      navigator.geolocation.getCurrentPosition = (ok) => {
        const position = { coords: { latitude, longitude, accuracy: 15 }, timestamp: Date.now() };
        setTimeout(() => ok(position as unknown as GeolocationPosition), delay);
      };
    },
    { ...where, delay: ms },
  );
}

test("localização que chega enquanto o Salvar espera a busca: nada é gravado antes de a pessoa ver o marcador", async ({ page }) => {
  await mockServices(page, { searchDelay: 3000 });
  await slowLocation(page, GPS, 1500);
  const drawer = await openNewUnit(page);
  const name = `GPS na espera ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await chooseStreetType(page, drawer, "Avenida");
  await drawer.getByLabel("Logradouro").fill("Curitiba");
  await drawer.getByLabel("Número").fill("4447");
  await pressGps(drawer); // sai do Número: procura "4447 Avenida Curitiba" (resposta em 3 s)
  await save.click(); // o aparelho ainda procura a localização
  await expect(status(drawer)).toHaveText(
    "Achamos o endereço no mapa, mas o marcador continua na sua localização. Confira o marcador e toque em Salvar de novo.",
    { timeout: 10_000 },
  );
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await expect(map(drawer)).toHaveAttribute("data-lat", GPS.latitude.toFixed(6));
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro"); // do endereço do ponto, no campo vazio
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);

  // Visto: o segundo Salvar grava o ponto que está no mapa
  await page.waitForTimeout(LOOK_MS);
  await save.click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba, 4447 · Centro");
});

test("endereço do GPS que chega depois de o marcador ir para longe: não preenche nada", async ({ page, context }) => {
  const calls = await mockServices(page, { reverseDelay: 2500 });
  await useLocation(context, GPS, 20);
  const drawer = await openNewUnit(page);
  const offer = drawer.getByRole("button", { name: "Levar o marcador para este endereço" });

  await pressGps(drawer);
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await tapMap(drawer, 0.85, 0.75); // centenas de metros do ponto do GPS (longe dos botões de zoom)
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await expect.poll(() => calls.reverseAnswered, { timeout: 8000 }).toBe(1);
  await letPageSettle(page);
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("");
  await expect(drawer.getByLabel("Número")).toHaveValue("");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("");
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");

  // A rua do GPS não ficou marcada como já procurada: digitá-la procura e oferece levar o marcador
  await drawer.getByLabel("Logradouro").fill("Av. Norte Sul");
  await drawer.getByLabel("Logradouro").press("Tab");
  await expect(offer).toBeVisible();
});

test("localização com 250 m de precisão: marca o ponto, mas não preenche o endereço", async ({ page, context }) => {
  const calls = await mockServices(page);
  await useLocation(context, GPS, 250);
  const drawer = await openNewUnit(page);

  await pressGps(drawer);
  await expect(status(drawer)).toHaveText("Marcador na sua localização atual. Precisão de cerca de 250 m: confira o marcador.");
  await expect(map(drawer)).toHaveAttribute("data-lat", GPS.latitude.toFixed(6));
  await letPageSettle(page);
  // A rua de um ponto a 250 m pode ser a do quarteirão ao lado: nem pergunta ao mapa
  expect(calls.reverse).toBe(0);
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("");
  await expect(drawer.getByLabel("Número")).toHaveValue("");
});

test("resposta estranha do mapa (número como número) não quebra os campos nem o Salvar", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const calls = await mockServices(page, { reverse: { road: "Avenida Norte Sul", house_number: 1200, suburb: {} } });
  await useLocation(context, GPS, 20);
  const drawer = await openNewUnit(page);

  await pressGps(drawer);
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("Norte Sul");
  await expect(drawer.getByLabel("Número")).toHaveValue("");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("");
  await drawer.getByLabel("Número").fill("10");
  await drawer.getByLabel("Número").press("Tab");
  await expect.poll(() => calls.search.length).toBe(1);
  // Salvar sem nome: só o erro do nome, nada de "number?.trim is not a function"
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(drawer.getByText("Informe o nome")).toBeVisible();
  await expect(page.getByText("Não foi possível salvar")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("localização negada: o aviso diz o que fazer e sai quando o ponto é marcado à mão", async ({ page, context }) => {
  await mockServices(page);
  await context.clearPermissions();
  const drawer = await openNewUnit(page);
  const denied = drawer.getByRole("alert").filter({ hasText: "Permita o acesso à localização nas configurações do navegador." });

  await pressGps(drawer);
  await expect(denied).toBeVisible();
  await expect(gpsButton(drawer)).toBeFocused();
  await expect(map(drawer)).not.toHaveAttribute("data-lat", /./);

  await tapMap(drawer, 0.5, 0.5);
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
  await expect(denied).toHaveCount(0);
});

test("localização imprecisa demais (computador sem GPS): não marca e o mapa fica na cidade", async ({ page, context }) => {
  await mockServices(page);
  await useLocation(context, CACOAL, 25000);
  const drawer = await openNewUnit(page);

  await pressGps(drawer);
  await expect(drawer.getByRole("alert").filter({ hasText: /^Sua localização veio imprecisa demais \(cerca de 25 km\)/ })).toBeVisible();
  await expect(map(drawer)).not.toHaveAttribute("data-lat", /./);
  await expect(map(drawer)).toHaveAttribute("data-source", "none");
  await expect(drawer.getByText(MISSING_POINT)).toHaveCount(0);
  await expect(status(drawer)).toHaveText("Digite o endereço ou toque no mapa para marcar a porta da unidade.");
  await expect(gpsButton(drawer)).toBeFocused();
  // A linha tracejada do município continua à vista
  const boundary = drawer.locator(".leaflet-overlay-pane path").first();
  expect((await boundary.boundingBox())?.width ?? 0).toBeGreaterThan(50);
});

test("localização precisa, mas fora do município: avisa e não marca", async ({ page, context }) => {
  const calls = await mockServices(page);
  await useLocation(context, CACOAL, 20);
  const drawer = await openNewUnit(page);

  await gpsButton(drawer).click();
  await expect(
    drawer.getByRole("alert").filter({ hasText: "Sua localização ficou fora de Rolim de Moura: o aparelho pode estar sem GPS. Digite o endereço ou toque no mapa." }),
  ).toBeVisible();
  await expect(map(drawer)).not.toHaveAttribute("data-lat", /./);
  expect(calls.reverse).toBe(0);
});

test("endereço do mapa que chega com o mouse no Salvar: os campos esperam o fim do clique e o Salvar pede para conferir o número", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, "mouse só no computador");
  const calls = await mockServices(page, { reverseDelay: 2000 });
  await useLocation(context, GPS, 20);
  const drawer = await openNewUnit(page);
  const name = `Endereço do mapa no clique ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });
  const gpsOnly = "Marcador na sua localização atual.";

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await pressGps(drawer);
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await expect(status(drawer)).toHaveText(gpsOnly);
  // Ela olha o marcador e vai ao Salvar; o endereço do ponto ainda não chegou
  await page.waitForTimeout(LOOK_MS);
  await save.scrollIntoViewIfNeeded();
  const before = (await save.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await expect.poll(() => calls.reverseAnswered, { timeout: 5000 }).toBe(1);
  await letPageSettle(page);
  // Com o mouse apertado, nada muda: nem os campos nem a frase do mapa (uma linha a mais)
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("");
  await expect(status(drawer)).toHaveText(gpsOnly);
  expect(Math.abs((await save.boundingBox())!.y - before.y)).toBeLessThanOrEqual(PRESSED_NUDGE_PX);
  await page.waitForTimeout(CLICK_MS);
  await page.mouse.up();

  // O clique valeu: o endereço entrou depois dele e o Salvar pede para conferir a rua e o número
  await expect(status(drawer)).toHaveText(`${gpsOnly} Endereço preenchido pelo mapa: confira a rua e o número. ${CONFIRM_SAVE}`);
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("Norte Sul");
  await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);

  // Conferido: o segundo Salvar grava
  await page.waitForTimeout(LOOK_MS);
  await save.click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Norte Sul");
});

test("ponto marcado à mão enquanto o aparelho procura a localização: vale o dela, e o aviso diz por quê", async ({ page }) => {
  await mockServices(page);
  await slowLocation(page, GPS, 1500);
  const drawer = await openNewUnit(page);

  await pressGps(drawer);
  await expect(drawer.getByRole("button", { name: "Procurando sua localização…" })).toBeVisible();
  await tapMap(drawer, 0.25, 0.4);
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
  const hand = await map(drawer).getAttribute("data-lat");
  await expect(drawer.getByRole("alert").filter({ hasText: HAND_WON })).toBeVisible({ timeout: 5000 });
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await expect(map(drawer)).toHaveAttribute("data-lat", hand!);
  await expect(gpsButton(drawer)).toBeVisible();
});

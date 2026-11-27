import { expect, test } from "@playwright/test";
import { letPageSettle, map, mockServices, opacityOf, openNewUnit, status, tapMap, zoomOut } from "./unidadesMock";

// O mapa do cadastro de unidade: toque fora do município, o marcador da busca
// à vista, a mira do teclado, o Nominatim pedindo calma e o zoom antes de fechar.
test.use({ serviceWorkers: "block" });

const OUTSIDE = "Este ponto fica fora de Rolim de Moura: toque dentro da linha tracejada.";
const MID_CURITIBA = "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade.";
/** O centro do mapa ao abrir (CITY_CENTER em config/city.ts) */
const CITY_CENTER_LAT = -11.7271;
/** Tempo da rolagem suave em lib/reveal.ts */
const SMOOTH_SCROLL_MS = 600;

test("toque fora do município: a linha do mapa avisa, o mapa não aproxima e o vermelho fica para o Salvar", async ({ page }) => {
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const boundary = drawer.locator(".leaflet-overlay-pane path").first();

  await zoomOut(page, drawer, 5);
  const before = await boundary.boundingBox();
  await tapMap(drawer, 0.97, 0.06); // canto do mapa, longe da cidade
  await expect(status(drawer)).toHaveText(OUTSIDE);
  await expect(status(drawer)).toHaveAttribute("data-kind", "outside");
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  await letPageSettle(page);
  // Sem zoom: a linha tracejada continua do mesmo tamanho, à vista
  const after = await boundary.boundingBox();
  expect(after?.width).toBeGreaterThan(50);
  expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0))).toBeLessThan(2);
  await expect(drawer.getByRole("alert")).toHaveCount(0);

  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(drawer.getByRole("alert").filter({ hasText: "Este ponto fica fora de Rolim de Moura. Marque dentro da linha tracejada." })).toBeVisible();

  // De volta para dentro: a frase volta a ser a do marcador
  await tapMap(drawer, 0.5, 0.5);
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
});

test("a busca leva o marcador: o mapa entra na tela com o marcador inteiro (1366×768 e celular)", async ({ page }, testInfo) => {
  if (testInfo.project.name === "painel") await page.setViewportSize({ width: 1366, height: 768 });
  await mockServices(page);
  const drawer = await openNewUnit(page);

  // O caminho de quem cadastra: CEP, rua, Tab, número, Tab, sem rolar a gaveta
  await drawer.getByLabel("CEP", { exact: true }).pressSequentially("76940000");
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();
  await page.keyboard.type("Av. Curitiba");
  await page.keyboard.press("Tab");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(drawer.locator(".leaflet-marker-icon")).toBeInViewport({ ratio: 1 });
  // O quadro do mapa inteiro (menos o arredondamento de meio pixel na borda)
  await expect(drawer.locator(".leaflet-container")).toBeInViewport({ ratio: 0.99 });
});

test("rua e número em seguida: o mapa termina inteiro na tela (a linha do mapa não encolhe durante a busca)", async ({ page }, testInfo) => {
  if (testInfo.project.name === "painel") await page.setViewportSize({ width: 1366, height: 768 });
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);

  await drawer.getByLabel("CEP", { exact: true }).pressSequentially("76940000");
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();
  // Sem esperar a rua: o número sai enquanto o mapa ainda rola até o marcador
  await page.keyboard.type("Av. Curitiba");
  await page.keyboard.press("Tab");
  await page.keyboard.type("4447");
  await page.keyboard.press("Tab");
  await expect.poll(() => calls.answered).toContain("4447 Avenida Curitiba");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await page.waitForTimeout(SMOOTH_SCROLL_MS + 100);
  // Antes, "Procurando…" (uma linha) encurtava a frase, o mapa subia no meio da rolagem e voltava cortado
  await expect(drawer.locator(".leaflet-container")).toBeInViewport({ ratio: 0.99 });
  await expect(drawer.getByLabel("Bairro")).toBeInViewport();
});

test("rua digitada e toque no vazio da gaveta (para fechar o teclado): o mapa entra na tela", async ({ page }, testInfo) => {
  if (testInfo.project.name === "painel") await page.setViewportSize({ width: 1366, height: 657 });
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);

  const touch = testInfo.project.use.hasTouch;
  // Como a pessoa faz: toca no campo e digita (o foco vem do toque)
  if (touch) await drawer.getByLabel("Logradouro").tap();
  else await drawer.getByLabel("Logradouro").click();
  await page.keyboard.type("Av. Curitiba 4447");
  // Ao lado do título "Endereço": nada ali recebe o foco, que vai para a própria gaveta
  const legend = await drawer.locator("legend", { hasText: "Endereço" }).boundingBox();
  const at = { x: legend!.x + legend!.width - 16, y: legend!.y + legend!.height / 2 };
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(drawer.locator(".leaflet-marker-icon")).toBeInViewport({ ratio: 1 });
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba"]);
});

test("toque no mapa meio fora da tela: o ponto marcado é o do dedo (a gaveta não rola entre apertar e soltar)", async ({ page }, testInfo) => {
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const container = drawer.locator(".leaflet-container");
  await expect(container).toBeVisible();
  // O meio do mapa 40 px acima da borda de baixo da tela, o resto dele fora
  await container.evaluate((el) => {
    const scroller = el.closest(".mantine-Drawer-content")!;
    const box = el.getBoundingClientRect();
    scroller.scrollTop += box.top + box.height / 2 - (window.innerHeight - 40);
  });
  const box = (await container.boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
  // O centro do mapa ainda é o da cidade (-11,7271): antes, o ponto caía 20 a 60 px abaixo
  expect(Math.abs(Number(await map(drawer).getAttribute("data-lat")) - CITY_CENTER_LAT)).toBeLessThan(0.001);
});

test("teclado: aproximar com o mapa deslocado e Enter marca o ponto sob a mira, não o de antes", async ({ page }) => {
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const latOf = async () => Number(await map(drawer).getAttribute("data-lat"));
  /** Seta ou zoom do Leaflet e o fim da animação dele (250 ms) */
  const key = async (name: string) => {
    await page.keyboard.press(name);
    await page.waitForTimeout(400);
  };

  await expect(drawer.locator(".leaflet-container")).toBeVisible(); // o mapa carrega depois da gaveta
  await drawer.getByRole("button", { name: "Usar minha localização" }).focus();
  await page.keyboard.press("Tab");
  await expect(drawer.locator(".leaflet-container")).toBeFocused();
  await key("Enter");
  await key("ArrowUp");
  await key("Enter");
  const north = await latOf();
  await key("+");
  await key("ArrowDown");
  await key("Enter");
  // Antes, o Leaflet devolvia o centro guardado antes do zoom: o marcador voltava para o ponto de cima
  expect(await latOf()).toBeLessThan(north);
  await expect(drawer.locator("[data-aim]")).toHaveAttribute("data-centered", "true");
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
});

test("tela baixa (zoom de 150%, celular deitado): o mapa entra na tela sem esconder o Bairro em que a pessoa digita", async ({ page }, testInfo) => {
  // 1366×768 com zoom de 150% = 911×438; iPhone deitado ≈ 750×342
  await page.setViewportSize(testInfo.project.name === "painel" ? { width: 911, height: 438 } : { width: 750, height: 342 });
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const bairro = drawer.getByLabel("Bairro");

  await drawer.getByLabel("CEP", { exact: true }).pressSequentially("76940000");
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();
  await page.keyboard.type("Av. Curitiba");
  await page.keyboard.press("Tab");
  await page.keyboard.type("4447");
  await page.keyboard.press("Tab");
  await expect(bairro).toBeFocused();
  await expect.poll(() => calls.answered).toContain("4447 Avenida Curitiba");
  await page.keyboard.type("Ce");
  await page.waitForTimeout(SMOOTH_SCROLL_MS + 100); // a rolagem suave e o acabamento dela (lib/reveal.ts)

  const header = await page.locator(".mantine-Drawer-header").boundingBox();
  const field = await bairro.boundingBox();
  const height = page.viewportSize()?.height ?? 0;
  expect(field && header).toBeTruthy();
  expect(field!.y, "Bairro atrás do título da gaveta").toBeGreaterThanOrEqual(header!.y + header!.height);
  expect(field!.y + field!.height, "Bairro abaixo da tela").toBeLessThanOrEqual(height);
  await expect(bairro).toHaveValue("Ce");
});

test("teclado no mapa: a mira e a dica aparecem; com toque, não", async ({ page }) => {
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const container = drawer.locator(".leaflet-container");
  const crosshair = drawer.locator('[data-aim="keyboard"] > span');
  const hint = drawer.getByText("Use as setas para mover o mapa e Enter para marcar o centro.", { exact: true });

  await expect(container).toBeVisible();
  expect(await opacityOf(crosshair)).toBe("0");
  await drawer.getByRole("button", { name: "Usar minha localização" }).focus();
  await page.keyboard.press("Tab");
  await expect(container).toBeFocused();
  await expect.poll(() => opacityOf(crosshair)).toBe("1");
  await expect.poll(() => opacityOf(hint)).toBe("1");

  // Enter marca o centro: o marcador fica sobre a mira, que some
  await page.keyboard.press("Enter");
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
  await expect.poll(() => opacityOf(crosshair)).toBe("0");

  // Toque no mapa: sem mira nem dica
  await drawer.getByLabel("Nome").focus();
  await tapMap(drawer, 0.3, 0.3);
  await expect.poll(() => opacityOf(hint)).toBe("0");
  expect(await opacityOf(crosshair)).toBe("0");
});

test("Nominatim pedindo calma (429): o mesmo endereço não é pedido de novo a cada campo", async ({ page }) => {
  const calls = await mockServices(page, { searchStatus: 429 });
  const drawer = await openNewUnit(page);

  await drawer.getByLabel("Logradouro").fill("Av. Curitiba");
  await drawer.getByLabel("Logradouro").press("Tab");
  await expect(status(drawer)).toHaveText("Não foi possível buscar o endereço agora. Toque no mapa para marcar o local.");
  // Passear pelos campos sem mudar nada (antes: um pedido por segundo, sem parar)
  for (let i = 0; i < 4; i += 1) {
    await drawer.getByLabel("Número").focus();
    await drawer.getByLabel("Bairro").focus();
    await drawer.getByLabel("Logradouro").focus();
  }
  await drawer.getByLabel("Nome").focus();
  await page.waitForTimeout(1200); // a vez de um pedido a mais (1 por segundo), se houvesse
  expect(calls.search.map((s) => s.street)).toEqual(["Avenida Curitiba"]);
  await expect(status(drawer)).toHaveText("Não foi possível buscar o endereço agora. Toque no mapa para marcar o local.");
});

for (const how of ["botão", "roda"] as const) {
  test(`zoom pelo ${how} e a gaveta fechada logo depois: nenhum erro do mapa`, async ({ page }, testInfo) => {
    test.skip(how === "roda" && testInfo.project.name !== "painel", "roda do mouse só no computador");
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await mockServices(page);
    let drawer = await openNewUnit(page);
    for (let i = 0; i < 3; i += 1) {
      if (i > 0) {
        await page.getByRole("button", { name: "Nova unidade" }).click();
        drawer = page.getByRole("dialog", { name: "Nova unidade" });
      }
      const container = drawer.locator(".leaflet-container");
      await expect(container).toBeVisible();
      if (how === "botão") {
        await drawer.getByRole("button", { name: "Aproximar" }).click();
        // A animação do zoom começou: o fim dela fica num timer de 250 ms
        await expect(drawer.locator(".leaflet-map-pane")).toHaveClass(/leaflet-zoom-anim/);
      } else {
        // A roda junta os giros por 40 ms antes de aproximar: fecha nesse meio-tempo
        await container.hover();
        await page.mouse.wheel(0, -300);
      }
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
    }
    await page.waitForTimeout(400); // passa o timer de 250 ms do Leaflet
    expect(errors).toEqual([]);
  });
}

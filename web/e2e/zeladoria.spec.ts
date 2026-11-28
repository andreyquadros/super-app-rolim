import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";
import { CURITIBA_LAT, GPS, LOOK_MS, mockServices, useLocation } from "./unidadesMock";

// Pedidos da reunião com a prefeitura (27/11/2026): quem não está no lugar
// marca o problema pelo endereço, a secretaria vai junto e a equipe encaminha.

const map = (page: Page) => page.getByTestId("mapa-do-problema");
const mapStatus = (page: Page) => page.getByTestId("situacao-do-mapa");
const CONFIRM = "Confira o marcador e toque em Continuar de novo.";
/** O "Enviar pedido" ignora o clique logo depois de a revisão aparecer (toque duplo no Continuar) */
const REVIEW_ARM_MS = 600;
const OFFER = "Levar o marcador para este endereço";

async function send(page: Page) {
  await expect(page.getByRole("heading", { name: "Confira e envie" })).toBeVisible();
  await page.waitForTimeout(REVIEW_ARM_MS);
  await page.getByRole("button", { name: "Enviar pedido" }).click();
  await expect(page.getByRole("heading", { name: "Pedido enviado!" })).toBeVisible();
}

async function startIssue(page: Page, category: string) {
  await signIn(page, "cidadao@rolim.test", "/zeladoria/nova");
  await page.getByRole("button", { name: new RegExp(`^${category}`) }).click();
  await expect(page.getByRole("heading", { name: "Onde fica?" })).toBeVisible();
}

async function chooseStreetType(page: Page, type: string) {
  await page.getByRole("textbox", { name: "Tipo", exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
}

async function tellWhatHappened(page: Page, title: string) {
  await expect(page.getByRole("heading", { name: "Conte o que aconteceu" })).toBeVisible();
  await page.getByLabel("Resumo do problema").fill(title);
  await page.getByLabel("O que está acontecendo?").fill("Desde ontem à noite, no cruzamento perto do banco.");
}

test("longe do lugar: a rua digitada leva o marcador, sem número e sem GPS", async ({ page }) => {
  // A resposta da rua chega depois do toque no Continuar: ele espera por ela
  const calls = await mockServices(page, { delays: { curitiba: 1500 } });
  await startIssue(page, "Sinalização e trânsito");
  await expect(mapStatus(page)).toHaveText("Use sua localização, digite a rua abaixo ou toque no mapa para marcar o local.");

  await chooseStreetType(page, "Avenida");
  await page.getByRole("textbox", { name: "Logradouro" }).fill("Curitiba");
  await page.getByRole("textbox", { name: "Bairro" }).fill("Centro");
  await page.getByLabel("Ponto de referência").fill("Semáforo em frente à Caixa Econômica");
  // O Continuar tira o foco do campo e começa a busca: espera a rua e pede para conferir o marcador
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(mapStatus(page)).toHaveText(
    `Marcador no meio da Avenida Curitiba: posição aproximada. Se souber, arraste até o ponto exato. ${CONFIRM}`,
  );
  await expect(map(page)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(map(page)).toHaveAttribute("data-source", "search");
  expect(calls.search.map((c) => c.street)).toContain("Avenida Curitiba");

  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("button", { name: "Continuar" }).click();
  await tellWhatHappened(page, "Semáforo desligado");
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "Confira e envie" })).toBeVisible();
  await expect(page.getByText("Avenida Curitiba · Centro")).toBeVisible();
  await expect(page.getByText(/Não escolhida: a prefeitura encaminha/)).toBeVisible();
  await send(page);
});

test("GPS no destino e depois a rua do problema: o Continuar oferece levar o marcador", async ({ page, context }) => {
  await mockServices(page);
  await useLocation(context, GPS, 20);
  await startIssue(page, "Sinalização e trânsito");
  await page.getByRole("button", { name: "Usar minha localização" }).click();
  await expect(map(page)).toHaveAttribute("data-source", "gps");
  await expect(page.getByRole("textbox", { name: "Logradouro" })).toHaveValue("Norte Sul");
  const gpsLat = await map(page).getAttribute("data-lat");
  // Tempo de ver o endereço que o GPS preencheu (senão o Continuar para por ele)
  await page.waitForTimeout(LOOK_MS);

  // O semáforo é na Avenida Curitiba, não onde a pessoa está agora
  await expect(page.getByRole("textbox", { name: "Número" })).toHaveValue("1200");
  await page.getByRole("textbox", { name: "Logradouro" }).fill("Curitiba");
  await page.getByRole("button", { name: "Continuar" }).click();
  // O número que o GPS trouxe era da outra rua: sai
  await expect(page.getByRole("textbox", { name: "Número" })).toHaveValue("");
  await expect(mapStatus(page)).toHaveText(`Achamos o endereço no mapa, mas o marcador continua na sua localização. ${CONFIRM}`);
  await expect(page.getByTestId("oferta-do-mapa")).toContainText("Se o problema é na rua digitada");
  await expect(page.getByRole("heading", { name: "Onde fica?" })).toBeVisible();
  await expect(map(page)).toHaveAttribute("data-lat", gpsLat ?? "");

  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("button", { name: OFFER }).click();
  await expect(map(page)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await page.getByRole("button", { name: "Continuar" }).click();
  await tellWhatHappened(page, "Semáforo desligado");
});

test("GPS no lugar do problema: o segundo Continuar segue com o marcador onde está", async ({ page, context }) => {
  await mockServices(page);
  await useLocation(context, GPS, 20);
  await startIssue(page, "Sinalização e trânsito");
  await page.getByRole("button", { name: "Usar minha localização" }).click();
  await expect(map(page)).toHaveAttribute("data-source", "gps");
  await expect(page.getByRole("textbox", { name: "Logradouro" })).toHaveValue("Norte Sul");
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("textbox", { name: "Logradouro" }).fill("Curitiba");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("button", { name: OFFER })).toBeVisible();
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("button", { name: "Continuar" }).click();
  await tellWhatHappened(page, "Semáforo desligado");
});

test("oferta que chegou antes do Continuar (mapa fora da vista) também para uma vez", async ({ page, context }) => {
  await mockServices(page);
  await useLocation(context, GPS, 20);
  await startIssue(page, "Sinalização e trânsito");
  await page.getByRole("button", { name: "Usar minha localização" }).click();
  await expect(page.getByRole("textbox", { name: "Logradouro" })).toHaveValue("Norte Sul");
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("textbox", { name: "Logradouro" }).fill("Curitiba");
  // Sai do Logradouro para o Número: a busca responde enquanto ela digita
  await page.getByRole("textbox", { name: "Número" }).click();
  await expect(page.getByTestId("oferta-do-mapa")).toBeVisible();
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(mapStatus(page)).toHaveText(`Achamos o endereço no mapa, mas o marcador continua na sua localização. ${CONFIRM}`);
  await expect(page.getByRole("heading", { name: "Onde fica?" })).toBeVisible();
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("button", { name: "Continuar" }).click();
  await tellWhatHappened(page, "Semáforo desligado");
});

test("toque no mapa e depois outra rua digitada: o Continuar para e mostra a oferta", async ({ page }) => {
  await mockServices(page);
  await startIssue(page, "Sinalização e trânsito");
  const box = await map(page).locator(".leaflet-container").boundingBox();
  if (!box) throw new Error("mapa sem tamanho");
  await map(page).locator(".leaflet-container").click({ position: { x: box.width * 0.3, y: box.height * 0.4 } });
  await expect(map(page)).toHaveAttribute("data-source", "manual");
  await expect(page.getByRole("textbox", { name: "Logradouro" })).toHaveValue("Norte Sul");
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("textbox", { name: "Logradouro" }).fill("Curitiba");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(mapStatus(page)).toHaveText(`Achamos o endereço no mapa, mas o marcador continua onde você colocou. ${CONFIRM}`);
  await expect(page.getByRole("button", { name: OFFER })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Onde fica?" })).toBeVisible();
});

test("GPS no lugar do problema e só o número digitado: segue sem oferecer o meio da rua", async ({ page, context }) => {
  // O OpenStreetMap de Rolim de Moura quase nunca tem o número: o GPS preenche só a rua
  await mockServices(page, { reverse: { road: "Avenida Norte Sul", suburb: "Centro" } });
  await useLocation(context, GPS, 20);
  await startIssue(page, "Ruas e calçadas");
  await page.getByRole("button", { name: "Usar minha localização" }).click();
  await expect(page.getByRole("textbox", { name: "Logradouro" })).toHaveValue("Norte Sul");
  const gpsLat = await map(page).getAttribute("data-lat");
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("textbox", { name: "Número" }).fill("500");
  await page.getByRole("button", { name: "Continuar" }).click();
  await tellWhatHappened(page, "Buraco na frente de casa");
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(map(page)).toHaveAttribute("data-lat", gpsLat ?? "");
  await expect(page.getByRole("button", { name: OFFER })).toHaveCount(0);
});

test("animal na rua já vem para a secretaria do Meio Ambiente, com GPS", async ({ page, context }) => {
  await mockServices(page, { reverse: { road: "Avenida Norte Sul", house_number: "1200", suburb: "Centro" } });
  await useLocation(context, GPS, 20);
  await startIssue(page, "Animais na rua");

  await page.getByRole("button", { name: "Usar minha localização" }).click();
  await expect(map(page)).toHaveAttribute("data-source", "gps");
  await expect(page.getByRole("textbox", { name: "Logradouro" })).toHaveValue("Norte Sul");
  await expect(page.getByRole("textbox", { name: "Bairro" })).toHaveValue("Centro");
  await page.waitForTimeout(LOOK_MS);
  await page.getByRole("button", { name: "Continuar" }).click();

  await tellWhatHappened(page, "Cachorro abandonado");
  const unit = page.getByRole("textbox", { name: "Secretaria responsável" });
  await expect(unit).toHaveValue("Secretaria de Meio Ambiente (exemplo)");
  await expect(page.getByText("Sugerida pelo tipo do problema. Dá para trocar.")).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "Confira e envie" })).toBeVisible();
  await expect(page.getByText("Secretaria de Meio Ambiente (exemplo)")).toBeVisible();
  await send(page);
});

test("servidora encaminha para outra secretaria e a cidadã vê a secretaria nova", async ({ page }) => {
  await signIn(page, "servidor@rolim.test", "/painel/zeladoria");
  await page.getByText("Entulho descartado na calçada").first().click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: "Encaminhar para" }).click();
  await page.getByRole("option", { name: "Hospital Municipal (exemplo)" }).click();
  await drawer.getByLabel("Motivo").fill("Entulho de reforma do hospital");
  await drawer.getByRole("button", { name: "Encaminhar" }).click();
  await expect(page.getByText("Pedido encaminhado para Hospital Municipal (exemplo).", { exact: true })).toBeVisible();
  await expect(drawer.getByText(/^Encaminhado por Ana Paula Ribeiro em /)).toBeVisible();
  // A secretaria nova é quem responde: a servidora não muda mais a situação
  await expect(drawer.getByText(/Este pedido é de Hospital Municipal \(exemplo\)/)).toBeVisible();
  await expect(drawer.getByRole("button", { name: /^Confirmar/ })).toHaveCount(0);
  await expect(drawer.getByText("Encaminhada para Hospital Municipal (exemplo). Motivo: Entulho de reforma do hospital")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Menu do usuário" }).click();
  await page.getByRole("menuitem", { name: "Sair" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  await signIn(page, "cidadao@rolim.test", "/protocolos");
  await page.getByText("Todos", { exact: true }).click();
  await page.getByText("Entulho descartado na calçada").click();
  await expect(page.getByText("Hospital Municipal (exemplo)")).toBeVisible();
  // A observação interna não aparece para a cidadã
  await expect(page.getByText(/Entulho de reforma do hospital/)).toHaveCount(0);
});

test("ouvidoria já abre com a hora do aparelho", async ({ page }) => {
  await signIn(page, "cidadao@rolim.test", "/ouvidoria/nova");
  await page.getByRole("button", { name: /^Elogio/ }).click();
  await expect(page.getByLabel("Horário")).toHaveValue(/^([01]\d|2[0-3]):[0-5]\d$/);
});

test("aviso com endereço de site vira link que abre em outra aba", async ({ page }) => {
  await page.goto("/comunicados");
  const link = page.getByRole("link", { name: /www\.exemplo\.gov\.br\/vacinacao/ });
  await expect(link).toHaveAttribute("href", "https://www.exemplo.gov.br/vacinacao");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

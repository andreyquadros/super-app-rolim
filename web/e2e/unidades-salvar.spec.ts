import { expect, test, type Locator, type Page } from "@playwright/test";
import { chooseStreetType, CURITIBA_LAT, GPS, letPageSettle, map, MISSING_POINT, mockServices, openNewUnit, tapMap, useLocation } from "./unidadesMock";

// O Salvar do cadastro de unidade: marcador à mão, limites do banco, erro fora
// da vista, Cancelar durante a espera da busca, sem internet e a gaveta fechada
// logo depois de o marcador mudar. O marcador que a pessoa não viu: unidades-conferir.
test.use({ serviceWorkers: "block" });

/** Rolagem da gaveta até o fim, como quem desce até o Salvar */
async function scrollToSave(drawer: Locator) {
  await drawer.getByRole("button", { name: "Salvar" }).scrollIntoViewIfNeeded();
}

/** A Curitiba marcada pela busca e o Logradouro trocado para a Norte Sul (resposta lenta), sem sair do campo */
async function curitibaThenNorteSul(page: Page, drawer: Locator, name: string) {
  await drawer.getByLabel("Nome").fill(name);
  await chooseStreetType(page, drawer, "Avenida");
  await drawer.getByLabel("Logradouro").fill("Curitiba");
  await drawer.getByLabel("Logradouro").press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await drawer.getByLabel("Logradouro").fill("Norte Sul");
}

test("marcador posto à mão: o Salvar não espera a busca nem pede para conferir", async ({ page }) => {
  await mockServices(page, { searchDelay: 3000 });
  const drawer = await openNewUnit(page);
  const name = `Marcador à mão ${Date.now()}`;

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await tapMap(drawer, 0.5, 0.5);
  await drawer.getByLabel("Logradouro").fill("Curitiba");
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Rua Curitiba");
});

test("só o que o banco aceita: Outro + \"BR\" pede para completar; com número, salva; nome e horário com teto", async ({ page }) => {
  await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Rodovia curta ${Date.now()}`;
  const street = drawer.getByLabel("Logradouro");

  // O navegador não deixa passar do limite do banco (200 e 120 caracteres)
  await drawer.getByLabel("Nome").fill("x".repeat(250));
  await expect(drawer.getByLabel("Nome")).toHaveValue("x".repeat(200));
  await drawer.getByLabel("Horário de funcionamento").fill("h".repeat(150));
  await expect(drawer.getByLabel("Horário de funcionamento")).toHaveValue("h".repeat(120));
  await drawer.getByLabel("Horário de funcionamento").fill("");

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await chooseStreetType(page, drawer, "Outro");
  await street.fill("BR");
  await tapMap(drawer, 0.5, 0.5);
  await drawer.getByRole("button", { name: "Salvar" }).click();
  // "BR" sozinho daria um endereço de 2 letras, que o banco recusa (antes: "Você não tem permissão…")
  await expect(drawer.getByText("Endereço curto demais: complete o logradouro.")).toBeVisible();
  await expect(street).toBeFocused();
  await expect(page.getByText("Não foi possível salvar")).toHaveCount(0);

  await drawer.getByLabel("Número").fill("1");
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("BR, 1");
});

test("o título da gaveta não muda enquanto ela fecha", async ({ page }) => {
  await mockServices(page);
  await openNewUnit(page);
  // Lido nas duas pinturas logo depois do Cancelar, no meio da saída da gaveta
  const titles = await page.evaluate(async () => {
    const read = () => document.querySelector(".mantine-Drawer-title")?.textContent ?? null;
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === "Cancelar");
    cancel?.click();
    const seen: Array<string | null> = [];
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      seen.push(read());
    }
    return seen;
  });
  expect(titles.filter((t) => t !== null).length).toBeGreaterThan(0);
  for (const title of titles) if (title !== null) expect(title).toBe("Nova unidade");
});

test.describe("erro ao salvar fora da vista", () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test("o foco e a tela vão até o primeiro campo com erro (o Logradouro, depois o mapa)", async ({ page }) => {
    await mockServices(page);
    const drawer = await openNewUnit(page);
    const street = drawer.getByLabel("Logradouro");

    await drawer.getByLabel("Nome").fill("Teste do foco");
    await tapMap(drawer, 0.5, 0.5);
    await scrollToSave(drawer);
    await drawer.getByRole("button", { name: "Salvar" }).click();
    await expect(street).toBeFocused();
    await expect(street).toBeInViewport();
    await expect(drawer.getByText("Informe o logradouro")).toBeInViewport();

    // Só o ponto faltando ("Pernambuco" não está no mapa): o foco vai ao mapa, com o erro logo abaixo
    const fresh = await openAgain(page);
    await fresh.getByLabel("Nome").fill("Teste do foco");
    await fresh.getByLabel("Logradouro").fill("Pernambuco");
    await scrollToSave(fresh);
    await fresh.getByRole("button", { name: "Salvar" }).click();
    const mapFrame = fresh.locator(".leaflet-container");
    await expect(mapFrame).toBeFocused();
    await expect(fresh.getByRole("alert").filter({ hasText: MISSING_POINT })).toBeInViewport();
    await expect(mapFrame).toHaveAttribute("aria-describedby", /\s/); // o erro entra na descrição do mapa
  });
});

/** Fecha a gaveta e abre outra "Nova unidade" (formulário limpo). */
async function openAgain(page: Page): Promise<Locator> {
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { name: "Nova unidade" }).click();
  return page.getByRole("dialog", { name: "Nova unidade" });
}

for (const how of ["Cancelar", "Esc"] as const) {
  test(`${how} enquanto o Salvar espera a busca: nada é salvo`, async ({ page }) => {
    const calls = await mockServices(page, { delays: { "norte sul": 2500 } });
    const drawer = await openNewUnit(page);
    const name = `Verif cancelar ${how} ${Date.now()}`;

    await curitibaThenNorteSul(page, drawer, name);
    await drawer.getByRole("button", { name: "Salvar" }).click(); // sai do campo: procura a Norte Sul e espera
    await expect(drawer.getByRole("button", { name: "Salvar" })).toHaveAttribute("aria-busy", "true");
    if (how === "Cancelar") await drawer.getByRole("button", { name: "Cancelar" }).click();
    else await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    // O tempo em que a busca teria respondido (1 s de vez + 2,5 s de atraso) passa e nada é gravado.
    // A busca da Norte Sul foi cancelada ainda na fila do 1 pedido por segundo: nem saiu
    await page.waitForTimeout(4000);
    await letPageSettle(page);
    expect(calls.search.map((s) => s.street)).toEqual(["Avenida Curitiba"]);
    await expect(page.getByText("Unidade salva.")).toHaveCount(0);
    await expect(page.locator("li, tr").filter({ hasText: name })).toHaveCount(0);
  });
}

test("sem internet: o Salvar não fica girando; avisa que a unidade vai quando a conexão voltar", async ({ page, context }) => {
  await mockServices(page);
  const drawer = await openNewUnit(page);

  await drawer.getByLabel("Nome").fill(`Sem internet ${Date.now()}`);
  await drawer.getByLabel("Logradouro").fill("Qualquer");
  await tapMap(drawer, 0.5, 0.5);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await context.setOffline(true);
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Sem conexão agora: a unidade fica guardada neste aparelho e é enviada quando a internet voltar.")).toBeVisible();
  await expect(drawer).toBeHidden();
  // O teste termina sem internet: a gravação na fila some com o navegador de teste
});

test("fechar a gaveta logo depois de o marcador mudar não deixa erro do mapa", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockServices(page);
  await useLocation(context, GPS, 20);
  let drawer = await openNewUnit(page);
  const cancel = () => drawer.getByRole("button", { name: "Cancelar" }).click();

  // Endereço achado: o mapa vai da cidade para a rua
  await chooseStreetType(page, drawer, "Avenida");
  await drawer.getByLabel("Logradouro").fill("Curitiba");
  await drawer.getByLabel("Logradouro").press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await cancel();
  // Toque no mapa e "Usar minha localização", fechando logo em seguida
  drawer = await reopen(page);
  await tapMap(drawer, 0.3, 0.3);
  await cancel();
  drawer = await reopen(page);
  await drawer.getByRole("button", { name: "Usar minha localização" }).click();
  await expect(map(drawer)).toHaveAttribute("data-source", "gps");
  await cancel();
  // O fim do zoom do Leaflet roda 250 ms depois: espera passar
  await page.waitForTimeout(400);
  expect(errors).toEqual([]);
});

async function reopen(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Nova unidade" }).click();
  return page.getByRole("dialog", { name: "Nova unidade" });
}

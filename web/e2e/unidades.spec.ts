import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import {
  chooseStreetType,
  CURITIBA_LAT,
  letPageSettle,
  LOOK_MS,
  map,
  MISSING_POINT,
  mockServices,
  OFFER_READ_MS,
  openNewUnit,
  status,
  streetType,
  tapMap,
} from "./unidadesMock";

// Cadastro de unidade no painel: CEP → rua e número → o mapa marca sozinho.
// O GPS ("Usar minha localização") e a edição estão em unidades-gps e unidades-edicao.
// Sem service worker: o page.route não vê pedidos que passam por ele.
test.use({ serviceWorkers: "block" });

const MID_CURITIBA = "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade.";

test("CEP geral leva à rua (digitado ou colado com ponto); CEP de outra cidade avisa", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const cep = drawer.getByLabel("CEP", { exact: true });

  await cep.pressSequentially("76940000");
  await expect(cep).toHaveValue("76940-000");
  await expect(drawer.getByText("CEP geral de Rolim de Moura: agora digite a rua e o número.")).toBeVisible();
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();

  // "76.940-000" é como o CEP aparece impresso: colado, passa pela máscara inteiro
  await cep.fill("");
  await cep.focus();
  await page.keyboard.insertText("76.940-000");
  await expect(cep).toHaveValue("76940-000");
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();

  await cep.fill("");
  await cep.pressSequentially("78987000");
  await expect(drawer.getByRole("alert").filter({ hasText: "Este CEP é de Cidade de Teste/MT. A unidade precisa ficar em Rolim de Moura." })).toBeVisible();
  await expect(cep).toHaveAttribute("aria-invalid", "true");
  expect(calls.cep).toEqual(["76940000", "78987000"]); // o colado veio da memória
  expect(calls.search).toHaveLength(0);
});

test("Enter no CEP não envia o formulário: nada de erro em vermelho", async ({ page }) => {
  await mockServices(page, { cepDelay: 500 });
  const drawer = await openNewUnit(page);
  const cep = drawer.getByLabel("CEP", { exact: true });

  await cep.pressSequentially("76940000");
  await cep.press("Enter"); // antes da resposta do ViaCEP
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();
  await cep.press("Enter"); // de novo, com o CEP já conferido: segue para a rua
  await expect(drawer.getByLabel("Logradouro")).toBeFocused();
  await expect(drawer.getByText("Informe o nome")).toHaveCount(0);
  await expect(drawer.getByText("Informe o logradouro")).toHaveCount(0);
  await expect(drawer.getByText(MISSING_POINT)).toHaveCount(0);
});

test("tipo escrito no Logradouro vai para o campo Tipo", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);

  await drawer.getByLabel("Logradouro").fill("Av. Curitiba");
  await drawer.getByLabel("Logradouro").press("Tab");
  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("Curitiba");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  expect(calls.search.map((s) => s.street)).toEqual(["Avenida Curitiba"]);
});

test("Tipo deixado em Rua: o mapa acha a Avenida, corrige o Tipo e não procura a cada tecla", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);

  await drawer.getByLabel("CEP", { exact: true }).pressSequentially("76940000");
  await expect(drawer.getByLabel("Logradouro")).toBeFocused(); // o Tipo ficou para trás, em "Rua"
  await page.keyboard.type("Curitiba");
  expect(calls.search).toHaveLength(0);
  await page.keyboard.press("Tab");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(map(drawer)).toHaveAttribute("data-lng", "-61.778274");
  await expect(map(drawer)).toHaveAttribute("data-source", "search");
  await expect(drawer.locator(".leaflet-marker-icon")).toBeVisible();
  await expect(drawer.getByText(MISSING_POINT)).toHaveCount(0); // a linha do mapa não é um erro

  await drawer.getByLabel("Número").pressSequentially("4447");
  await drawer.getByLabel("Número").press("Tab");
  await expect.poll(() => calls.search.length).toBe(3);
  await drawer.getByLabel("Bairro").press("Tab"); // nada mudou: não procura de novo
  const [typed, typeless, withNumber] = calls.search;
  expect([typed.street, typeless.street, withNumber.street]).toEqual(["Rua Curitiba", "Curitiba", "4447 Avenida Curitiba"]);
  expect(withNumber.params.get("city")).toBe("Rolim de Moura");
  expect(withNumber.params.get("bounded")).toBe("1");
  // Um pedido por segundo (medido no Playwright, ao chegar o pedido interceptado: folga para o atraso da interceptação)
  expect(typeless.at - typed.at).toBeGreaterThanOrEqual(900);
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  expect(calls.search).toHaveLength(3);
});

test("rua trocada e não achada: o marcador da rua anterior sai e o Salvar pede o ponto", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");

  await chooseStreetType(page, drawer, "Avenida");
  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);

  await street.fill("Pernambuco");
  await street.press("Enter");
  await expect(status(drawer)).toHaveText(
    "Não achamos esse endereço no mapa. O marcador do endereço anterior saiu do mapa. Toque no mapa para marcar o local.",
  );
  await expect(map(drawer)).not.toHaveAttribute("data-lat", /./);
  await expect(drawer.locator(".leaflet-marker-icon")).toHaveCount(0);
  expect(calls.search.map((s) => s.street)).toEqual(["Avenida Curitiba", "Avenida Pernambuco", "Pernambuco"]);

  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(drawer.getByRole("alert").filter({ hasText: MISSING_POINT })).toBeVisible();
});

test("resposta atrasada de outra rua não tira o marcador da rua digitada", async ({ page }) => {
  const calls = await mockServices(page, { delays: { "norte sul": 2500 } });
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");

  await chooseStreetType(page, drawer, "Avenida");
  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await street.fill("Norte Sul");
  await street.press("Enter");
  await expect(status(drawer)).toHaveText("Procurando o endereço no mapa…");
  await expect.poll(() => calls.search.length).toBe(2);
  await street.fill("Curitiba");
  await street.press("Enter"); // da memória
  await expect(status(drawer)).toHaveText(MID_CURITIBA);

  await expect.poll(() => calls.answered, { timeout: 8000 }).toContain("Avenida Norte Sul");
  await letPageSettle(page);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  expect(calls.search).toHaveLength(2);
});

test("marcador posto à mão não sai do lugar: o botão oferece levá-lo", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");
  const offer = drawer.getByRole("button", { name: "Levar o marcador para este endereço" });

  await tapMap(drawer, 0.2, 0.25);
  await expect(status(drawer)).toHaveText("Marcador colocado por você.");
  await expect(map(drawer)).toHaveAttribute("data-source", "manual");
  const placed = await map(drawer).getAttribute("data-lat");

  await street.fill("Inexistente");
  await street.press("Enter"); // Enter procura (e não envia o formulário)
  await expect(status(drawer)).toHaveText("Não achamos esse endereço no mapa. O marcador continua onde está.");
  await expect(drawer.getByText("Informe o logradouro")).toHaveCount(0);

  await street.fill("Curitiba");
  await street.press("Enter");
  await expect(status(drawer)).toHaveText("Achamos o endereço no mapa, mas o marcador continua onde você colocou.");
  await expect(map(drawer)).toHaveAttribute("data-lat", placed!);
  expect(calls.search.map((s) => s.street)).toEqual(["Rua Inexistente", "Inexistente", "Rua Curitiba", "Curitiba"]);

  // Número digitado e o toque direto na oferta (já lida): o campo sai de foco e procura, mas o toque vale
  await drawer.getByLabel("Número").fill("4447");
  await page.waitForTimeout(OFFER_READ_MS);
  await offer.click();
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(map(drawer)).toHaveAttribute("data-source", "search");
  await expect.poll(() => calls.search.length).toBe(5);
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(drawer.locator(".leaflet-container")).toBeFocused();
  await expect(offer).toHaveCount(0);
});

test("salvar: sem endereço mostra os erros; logo depois de digitar, a busca leva o marcador e o próximo Salvar grava", async ({ page }) => {
  const calls = await mockServices(page, { searchDelay: 800 });
  const drawer = await openNewUnit(page);
  const name = `Unidade de teste ${Date.now()}`;
  const save = drawer.getByRole("button", { name: "Salvar" });

  await drawer.getByLabel("Nome").fill(name);
  await save.click();
  await expect(drawer.getByText("Informe o logradouro")).toBeVisible();
  await expect(drawer.getByRole("alert").filter({ hasText: MISSING_POINT })).toBeVisible();

  // Inativa: a unidade de teste não aparece para a população
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await chooseStreetType(page, drawer, "Avenida");
  await drawer.getByLabel("Logradouro").fill("Curitiba");
  await drawer.getByLabel("Número").fill("4447");
  await drawer.getByLabel("Bairro").fill("Centro");
  // Salvar direto, sem sair dos campos: espera o marcador chegar e pede para conferir
  await save.click();
  await expect(status(drawer)).toHaveText(`${MID_CURITIBA} Confira o marcador e toque em Salvar de novo.`);
  await expect(drawer.getByText(MISSING_POINT)).toHaveCount(0);
  await expect(page.getByText("Unidade salva.")).toHaveCount(0);
  await page.waitForTimeout(LOOK_MS); // ela olha o marcador
  await save.click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(drawer).toBeHidden();
  expect(calls.search.map((s) => s.street)).toContain("4447 Avenida Curitiba");
  const row = page.locator("li, tr").filter({ hasText: name });
  await expect(row).toContainText("Avenida Curitiba, 4447 · Centro");

  // O ponto salvo é o da rua achada
  await row.getByRole("button", { name }).click();
  const edit = page.getByRole("dialog", { name: "Editar cadastro" });
  await expect(map(edit)).toHaveAttribute("data-lat", CURITIBA_LAT);
  await expect(map(edit)).toHaveAttribute("data-source", "saved");
  await edit.getByRole("button", { name: "Cancelar" }).click();
});

for (const scheme of ["light", "dark"] as const) {
  test.describe(`acessibilidade do cadastro (${scheme === "light" ? "claro" : "escuro"})`, () => {
    test.use({ colorScheme: scheme });

    test("gaveta sem violações, com aviso do CEP e a oferta do marcador", async ({ page }) => {
      await mockServices(page);
      const drawer = await openNewUnit(page);
      await drawer.getByLabel("CEP", { exact: true }).pressSequentially("78987000");
      await expect(drawer.getByRole("alert").first()).toBeVisible();
      await tapMap(drawer, 0.2, 0.25);
      await chooseStreetType(page, drawer, "Avenida");
      await drawer.getByLabel("Logradouro").fill("Curitiba");
      await drawer.getByLabel("Logradouro").press("Enter");
      await expect(drawer.getByRole("button", { name: "Levar o marcador para este endereço" })).toBeVisible();
      const results = await new AxeBuilder({ page })
        .include('[role="dialog"]')
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .exclude(".leaflet-container")
        .analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });
}

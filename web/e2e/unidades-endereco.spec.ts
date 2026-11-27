import { expect, test } from "@playwright/test";
import { chooseStreetType, CURITIBA_LAT, LOOK_MS, map, mockServices, NORTE_SUL_LAT, openNewUnit, status, streetType, tapMap } from "./unidadesMock";

// Endereço escrito inteiro no Logradouro (o hábito do print da prefeitura) e
// rua achada com nome só parecido. Serviços simulados (unidadesMock.ts).
test.use({ serviceWorkers: "block" });

const MID_CURITIBA = "Marcador no meio da Avenida Curitiba: posição aproximada. Arraste até a porta da unidade.";
/** O texto do print enviado pela prefeitura, exatamente como foi digitado */
const ADMIN_LINE = "78987-000, Av. Curitiba, 4447 -Centro, Rolim de Moura -RO, 76940-000";

test("o endereço inteiro do print colado no Logradouro: cada pedaço no seu campo, o mapa marca e salva a linha limpa", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Unidade colada ${Date.now()}`;
  const street = drawer.getByLabel("Logradouro");

  await drawer.getByLabel("Nome").fill(name);
  await street.focus();
  await page.keyboard.insertText(ADMIN_LINE);
  await street.press("Tab");

  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba"]);
  // O primeiro CEP do texto vai para o campo do CEP: é de outra cidade, e o aviso mostra
  const cep = drawer.getByLabel("CEP", { exact: true });
  await expect(cep).toHaveValue("78987-000");
  await expect(drawer.getByRole("alert").filter({ hasText: "Este CEP é de Cidade de Teste/MT." })).toBeVisible();

  // O aviso do CEP não impede de salvar; a linha salva não tem cidade nem CEP
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  // Ela olha o marcador que a busca pôs (um Salvar logo depois pararia para conferir)
  await page.waitForTimeout(LOOK_MS);
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(page.locator("li, tr").filter({ hasText: name })).toContainText("Avenida Curitiba, 4447 · Centro");
});

test("endereço digitado com vírgula depois do CEP geral: separa número e bairro e procura uma vez", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");

  await drawer.getByLabel("CEP", { exact: true }).pressSequentially("76940000");
  await expect(street).toBeFocused();
  await page.keyboard.type("Curitiba, 4447 - Centro");
  await street.press("Enter");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  // "4447 Rua Curitiba" não existe; sem o tipo acha a Avenida e corrige o Tipo
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Rua Curitiba", "4447 Curitiba"]);
  await expect(streetType(drawer)).toHaveValue("Avenida");
});

test("nome só parecido (\"Norte\"): o marcador vai, a frase diz o nome do mapa e o Tipo não muda", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");
  const similar = "No mapa, o nome mais parecido é “Avenida Norte Sul”: confira o nome da rua. Marcador aproximado: arraste até a porta da unidade.";

  // Tipo deixado em Rua: "Rua Norte" não existe e "Norte" acha a Avenida Norte Sul
  await drawer.getByLabel("Número").fill("55");
  await street.fill("Norte");
  await street.press("Tab");
  await expect(status(drawer)).toHaveText(similar);
  await expect(map(drawer)).toHaveAttribute("data-lat", NORTE_SUL_LAT);
  await expect(streetType(drawer)).toHaveValue("Rua"); // "Avenida Norte" seria uma rua que não existe
  expect(calls.search.map((s) => s.street)).toEqual(["55 Rua Norte", "55 Norte"]);

  // Com o Tipo certo, a frase ainda não repete o nome digitado
  await chooseStreetType(page, drawer, "Avenida");
  await street.press("Enter");
  await expect(status(drawer)).toHaveText(similar);

  // Marcador posto à mão: a oferta também diz o nome do mapa
  await tapMap(drawer, 0.2, 0.25);
  await drawer.getByLabel("Número").fill("56");
  await drawer.getByLabel("Número").press("Enter");
  await expect(status(drawer)).toHaveText("No mapa, o nome mais parecido é “Avenida Norte Sul”, mas o marcador continua onde você colocou.");
  await expect(drawer.getByRole("button", { name: "Levar o marcador para este endereço" })).toBeVisible();
});

test("número sem vírgula (\"Av. Curitiba 4447\", \"Curitiba 4447\"): vai para o Número e o mapa acha a rua", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");

  await street.fill("Av. Curitiba 4447");
  await street.press("Tab");
  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba"]);

  // Tipo já escolhido e o número escrito junto do nome
  await drawer.getByLabel("Número").fill("");
  await street.fill("Curitiba 1200");
  await street.press("Enter");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("1200");
  await expect.poll(() => calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba", "1200 Avenida Curitiba"]);
  await expect(status(drawer)).toHaveText(MID_CURITIBA);

  // Na Linha o número é o nome: fica no Logradouro
  await chooseStreetType(page, drawer, "Linha");
  await drawer.getByLabel("Número").fill("");
  await street.fill("184");
  await street.press("Tab");
  await expect(street).toHaveValue("184");
  await expect(drawer.getByLabel("Número")).toHaveValue("");
});

test("vírgula antes do número com o bairro depois (\"Av. Curitiba, 4447 Centro\"): salva sem vírgula repetida", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const name = `Vírgula e bairro ${Date.now()}`;
  const street = drawer.getByLabel("Logradouro");

  await drawer.getByLabel("Nome").fill(name);
  await drawer.getByLabel("Ativa (aparece no app)").uncheck();
  await street.fill("Av. Curitiba, 4447 Centro");
  await street.press("Tab");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba"]);

  // Ela olha o marcador que a busca pôs (um Salvar logo depois pararia para conferir)
  await page.waitForTimeout(LOOK_MS);
  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  const row = page.locator("li, tr").filter({ hasText: name });
  await expect(row).toContainText("Avenida Curitiba, 4447 · Centro");
  await expect(row).not.toContainText(",,");
});

test("endereço colado no CEP: o CEP fica no campo, a rua vai para o Logradouro e o foco também", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const cep = drawer.getByLabel("CEP", { exact: true });
  const street = drawer.getByLabel("Logradouro");

  await cep.focus();
  await page.keyboard.insertText(ADMIN_LINE);
  await expect(cep).toHaveValue("78987-000"); // o primeiro CEP do texto, não os algarismos todos juntos
  await expect(drawer.getByRole("alert").filter({ hasText: "Este CEP é de Cidade de Teste/MT." })).toBeVisible();
  await expect(street).toBeFocused();
  await expect(streetType(drawer)).toHaveValue("Avenida");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba"]);
  expect(calls.cep).toEqual(["78987000"]);
});

test("rua começada no CEP por engano: a primeira letra leva o foco ao Logradouro e o resto continua lá", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");

  await drawer.getByLabel("CEP", { exact: true }).focus();
  await page.keyboard.type("Av. Curitiba 4447");
  await expect(street).toBeFocused();
  await expect(drawer.getByLabel("CEP", { exact: true })).toHaveValue("");
  await expect(street).toHaveValue("Av. Curitiba 4447");
  await page.keyboard.press("Tab");
  await expect(street).toHaveValue("Curitiba");
  await expect(drawer.getByLabel("Número")).toHaveValue("4447");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  expect(calls.search.map((s) => s.street)).toEqual(["4447 Avenida Curitiba"]);
  expect(calls.cep).toEqual([]);
});

test("número com traço ou palavras em volta (\"- 4447\", \"n 1200\", \"99 Centro\"): vai para o Número e o mapa acha a rua", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const street = drawer.getByLabel("Logradouro");
  const number = drawer.getByLabel("Número");

  await street.fill("Av. Curitiba - 4447");
  await street.press("Tab");
  await expect(street).toHaveValue("Curitiba");
  await expect(number).toHaveValue("4447"); // antes: "4447" ia para o Bairro
  await expect(drawer.getByLabel("Bairro")).toHaveValue("");
  await expect(status(drawer)).toHaveText(MID_CURITIBA);

  await number.fill("");
  await street.fill("Curitiba n 1200");
  await street.press("Enter");
  await expect(street).toHaveValue("Curitiba");
  await expect(number).toHaveValue("1200");
  // A vez do pedido seguinte (1 por segundo): sem esperar, o 1200 seria trocado pelo 99 ainda na fila
  await expect.poll(() => calls.search.length).toBe(2);

  await number.fill("");
  await street.fill("Curitiba 99 Centro");
  await street.press("Tab");
  await expect(street).toHaveValue("Curitiba");
  await expect(number).toHaveValue("99");
  await expect(drawer.getByLabel("Bairro")).toHaveValue("Centro");
  // Limpar o Número e sair dele também procura ("Avenida Curitiba"), se a vez chegar antes do Tab
  await expect.poll(() => calls.search.at(-1)?.street).toBe("99 Avenida Curitiba");
  expect(calls.search.map((s) => s.street).slice(0, 2)).toEqual(["4447 Avenida Curitiba", "1200 Avenida Curitiba"]);
  await expect(status(drawer)).toHaveText(MID_CURITIBA);
  await expect(map(drawer)).toHaveAttribute("data-lat", CURITIBA_LAT);
});

test("tecla errada no CEP e a linha da cidade colada nele: o CEP fica e nada vai para o Logradouro", async ({ page }) => {
  const calls = await mockServices(page);
  const drawer = await openNewUnit(page);
  const cep = drawer.getByLabel("CEP", { exact: true });
  const street = drawer.getByLabel("Logradouro");

  // Letra O no lugar do zero: a letra sai e o que já foi digitado fica
  await cep.focus();
  await page.keyboard.type("7694O-000");
  await expect(cep).toHaveValue("76940-00");
  await expect(cep).toBeFocused();
  await expect(street).toHaveValue("");

  // Vírgula no meio: os algarismos ficam e o CEP geral leva à rua
  await cep.fill("");
  await page.keyboard.type("76940,000");
  await expect(cep).toHaveValue("76940-000");
  await expect(street).toBeFocused();
  await expect(street).toHaveValue("");

  // A linha da cidade colada: o nome da cidade não vira rua (há uma "Avenida Rolim de Moura" no mapa)
  await cep.fill("");
  await cep.focus();
  await page.keyboard.insertText("Rolim de Moura - RO, 76940-000");
  await expect(cep).toHaveValue("76940-000");
  await expect(street).toHaveValue("");
  await expect(streetType(drawer)).toHaveValue("Rua");
  expect(calls.search).toEqual([]);
  expect(calls.cep).toEqual(["76940000"]); // a mesma resposta guardada, sem perguntar de novo
});

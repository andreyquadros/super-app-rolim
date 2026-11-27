import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";
import { letPageSettle, map, mockServices, status } from "./unidadesMock";

// Editar uma unidade do exemplo (scripts/seed-emulator.mjs) com endereço em
// texto livre, de antes dos campos separados.
test.use({ serviceWorkers: "block" });

const UNIT = "UBS Centro (exemplo)";
const SAVED = "Rua Exemplo, 100 - Centro";

async function openUnit(page: Page) {
  const row = page.locator("li, tr").filter({ hasText: UNIT });
  await row.getByRole("button", { name: UNIT }).click();
  return { row, drawer: page.getByRole("dialog", { name: "Editar cadastro" }) };
}

test("salvar sem mexer no endereço guarda o texto salvo, byte a byte", async ({ page }) => {
  const calls = await mockServices(page);
  await signIn(page, "admin@rolim.test", "/painel/unidades");
  const { row, drawer } = await openUnit(page);
  await expect(row).toContainText(SAVED);
  await expect(drawer.getByText(`Endereço cadastrado: “${SAVED}”.`)).toBeVisible();
  await expect(drawer.getByLabel("Logradouro")).toHaveValue("Exemplo");
  await expect(map(drawer)).toHaveAttribute("data-source", "saved");

  await drawer.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Unidade salva.")).toBeVisible();
  await expect(drawer).toBeHidden();
  await expect(row.getByText(SAVED, { exact: true })).toBeVisible();
  expect(calls.search).toHaveLength(0);
});

test("passar pelos campos sem mudar não procura; mudar procura sem mover o ponto salvo", async ({ page }) => {
  const calls = await mockServices(page);
  await signIn(page, "admin@rolim.test", "/painel/unidades");
  const { drawer } = await openUnit(page);
  const point = await map(drawer).getAttribute("data-lat");

  // Nome → CEP → Tipo → Logradouro → Número → Bairro, sem digitar nada
  await drawer.getByLabel("Nome").focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("Tab");
  await expect(drawer.getByLabel("Bairro")).toBeFocused();
  await page.keyboard.press("Tab");
  await letPageSettle(page);
  // Uma busca trocaria a frase na hora ("Procurando…")
  await expect(status(drawer)).toHaveText("Marcador na posição salva da unidade. Arraste ou toque no mapa para mudar.");
  // E o primeiro pedido seria "100 Rua Exemplo"
  await drawer.getByLabel("Número").fill("150");
  await drawer.getByLabel("Número").press("Tab");
  await expect.poll(() => calls.search.length).toBeGreaterThanOrEqual(1);
  expect(calls.search[0].street).toBe("150 Rua Exemplo");
  await expect(status(drawer)).toHaveText("Não achamos esse endereço no mapa. O marcador continua onde está.");

  await drawer.getByLabel("Logradouro").fill("Curitiba");
  await drawer.getByLabel("Logradouro").press("Tab");
  // O Tipo do cadastro (Rua) fica: o mapa só achou "Curitiba" como Avenida
  await expect(status(drawer)).toHaveText("Achamos o endereço no mapa, mas o marcador continua na posição salva.");
  await expect(drawer.getByRole("textbox", { name: "Tipo", exact: true })).toHaveValue("Rua");
  await expect(map(drawer)).toHaveAttribute("data-lat", point!);
  await expect(map(drawer)).toHaveAttribute("data-source", "saved");
  await expect(drawer.getByText(/Ao salvar, passa a ser “Rua Curitiba, 150 · Centro”/)).toBeVisible();
  await drawer.getByRole("button", { name: "Cancelar" }).click();
  expect(calls.search.map((s) => s.street)).toEqual(["150 Rua Exemplo", "150 Exemplo", "150 Rua Curitiba", "150 Curitiba"]);
});

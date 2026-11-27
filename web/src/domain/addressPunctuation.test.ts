import { describe, expect, it } from "vitest";
import { composeAddressLine, readAddressText, readTypedAddress } from "./addressLine";
import { readLegacy, tidyStreet } from "./addressText";

// Pontuação entre a rua e o número, com palavras depois dele: "Rua Corumbiara,
// 4589 Centro" era salvo como "Rua Corumbiara,, 4589 · Centro".
const free = { streetType: "Rua", hasNumber: false };

/** O que o formulário guardaria do texto escrito no Logradouro (sem trocar o Tipo "Rua" sem tipo escrito) */
function saved(text: string): string {
  const line = readAddressText(text, free);
  const fields = line.typed ?? { streetType: "Rua", streetName: line.street };
  return composeAddressLine({ ...fields, number: line.number, neighborhood: line.neighborhood });
}

describe("vírgula (ou ; . /) antes do número seguido de palavras", () => {
  it.each([
    ["Rua Corumbiara, 4589 Centro", "Rua", "Corumbiara", "4589", "Centro"],
    ["Rua Corumbiara, 4589 Centro, Rolim de Moura - RO", "Rua", "Corumbiara", "4589", "Centro"],
    ["Rua Corumbiara, 4589 Sala 2", "Rua", "Corumbiara", "4589 Sala 2", ""],
    ["Av. Curitiba, 4447 apto 2", "Avenida", "Curitiba", "4447 apto 2", ""],
    ["Av. Curitiba, 4447 A", "Avenida", "Curitiba", "4447 A", ""],
    ["Av. Curitiba, 4447 fundos", "Avenida", "Curitiba", "4447 fundos", ""],
    ["Av. Curitiba, 4447 Cidade Alta", "Avenida", "Curitiba", "4447", "Cidade Alta"],
    ["AV. CURITIBA, 4447 CENTRO", "Avenida", "CURITIBA", "4447", "CENTRO"],
    ["Av. Curitiba, nº 4447 Centro", "Avenida", "Curitiba", "4447", "Centro"],
    ["Av. Curitiba, n 4447 Centro", "Avenida", "Curitiba", "4447", "Centro"],
    ["Av. Curitiba,4447 Centro", "Avenida", "Curitiba", "4447", "Centro"],
    ["Av. Curitiba, S/N Centro", "Avenida", "Curitiba", "S/N", "Centro"],
    ["Av. Curitiba; 4447", "Avenida", "Curitiba", "4447", ""],
    ["Av. Curitiba / 4447", "Avenida", "Curitiba", "4447", ""],
    ["Av. Curitiba. 4447", "Avenida", "Curitiba", "4447", ""],
    // Traço antes do número com o bairro sem separador: o número não vai para o Bairro
    ["Av. Curitiba - 4447 Centro", "Avenida", "Curitiba", "4447", "Centro"],
    ["Rua Corumbiara – S/N Cidade Alta", "Rua", "Corumbiara", "S/N", "Cidade Alta"],
  ])("%s → %s %s, número %s, bairro %s", (text, streetType, streetName, number, neighborhood) => {
    const line = readTypedAddress(text, free);
    expect(line?.typed, text).toEqual({ streetType, streetName });
    expect(line?.street, text).toBe(`${text.slice(0, text.search(/\s/))} ${streetName}`);
    expect(line?.number, text).toBe(number);
    expect(line?.neighborhood, text).toBe(neighborhood);
  });

  it("colado no campo do CEP: a rua sai sem a vírgula", () => {
    const line = readAddressText("76940-000 - Av. Curitiba, 4447 apto 2", free);
    expect(line.typed).toEqual({ streetType: "Avenida", streetName: "Curitiba" });
    expect(line.number).toBe("4447 apto 2");
    expect(line.cep).toBe("76940000");
  });

  it("o endereço salvo não tem vírgula repetida nem pontuação antes da vírgula", () => {
    expect(saved("Rua Corumbiara, 4589 Centro")).toBe("Rua Corumbiara, 4589 · Centro");
    expect(saved("Av. Curitiba, 4447 apto 2")).toBe("Avenida Curitiba, 4447 apto 2");
    expect(saved("Av. Curitiba; 4447")).toBe("Avenida Curitiba, 4447");
    expect(saved("Av. Curitiba, S/N Centro")).toBe("Avenida Curitiba, S/N · Centro");
  });

  it("sem número depois da vírgula: o que vem depois continua sendo o bairro (ou o nome)", () => {
    expect(readLegacy("Av. Curitiba, Centro")).toEqual({ street: "Av. Curitiba", number: "", neighborhood: "Centro" });
    // "10 de Abril" não é número + bairro: nada é tirado do texto
    expect(readAddressText("Rua X, 10 de Abril", free).number).toBe("");
  });

  it("o ponto de abreviação curta fica no nome", () => {
    expect(tidyStreet("Rua José da Silva Jr.")).toBe("Rua José da Silva Jr.");
    expect(tidyStreet("Av.")).toBe("Av.");
    expect(tidyStreet("Av. Curitiba.")).toBe("Av. Curitiba");
    // Também sem número depois: o ponto final não fica no Logradouro
    expect(readAddressText("Av. Curitiba.", free).typed).toEqual({ streetType: "Avenida", streetName: "Curitiba" });
    expect(readTypedAddress("Rua José da Silva Jr. 100", free)?.typed?.streetName).toBe("José da Silva Jr.");
  });
});

describe("propriedade: a rua separada nunca termina em pontuação", () => {
  const STREETS = ["Rua Corumbiara", "Av. Curitiba", "AV CURITIBA", "Travessa Goiás", "Curitiba", "Rua 7 de Setembro"];
  // Ponto e vírgula, barra e ponto colados no número ("X;4447") não separam: o texto fica no nome, sem vírgula a mais
  const SEPARATORS = [",", ", ", " , ", "; ", " ; ", " / ", "/ ", ". ", " - ", " – ", ",,", ", ,"];
  const DOORS = ["4447", "4589", "12-B", "100A", "nº 10", "n 10", "S/N", "s/nº"];
  const TAILS = ["", " Centro", " Cidade Alta", " apto 2", " fundos", " B", " - Centro", ", Centro", ", Rolim de Moura - RO"];

  it("para toda combinação de rua, separador, número e o que vem depois", () => {
    for (const street of STREETS)
      for (const separator of SEPARATORS)
        for (const door of DOORS)
          for (const tail of TAILS) {
            const text = `${street}${separator}${door}${tail}`;
            const line = readAddressText(text, free);
            const name = line.typed?.streetName ?? line.street;
            expect(name, text).not.toMatch(/[,;/–-]$|\s$/);
            expect(line.street, text).not.toMatch(/[,;/–-]$/);
            expect(saved(text), text).not.toMatch(/,,|[;/]\s*,|\s,/);
            // O número da porta foi para o Número (nada dele ficou no nome)
            expect(line.number, text).not.toBe("");
          }
  });
});

import { describe, expect, it } from "vitest";
import { STREET_TYPES } from "./catalog";
import { composeAddressLine, parseAddressLine, readAddressText, readTypedAddress, splitTypedStreet } from "./addressLine";
import { isCityOnly, looksLikeAddress, readDoorFirst, splitTrailingDoor, stripCityAndCep } from "./addressText";

// Valores que o formulário produz (o logradouro sem vírgula nem "·")
const NAMES = ["Curitiba", "Norte Sul", "25 de Agosto", "Dom Pedro II", "Rua Nova", "Av. Brasil", "São João", "Rio Branco", "BR-364"];
// O que o campo Número aceita e volta igual mesmo sem bairro depois
const NUMBERS = ["", "4447", "1200A", "12-B", "S/N", "km 5", "3/1", "100 A", "Lote 5", "SN", "nº 10", "Qd 3 Lt 5", "km 5,5", "S/Nº", "s/nº", "S/N°", "Sem número", "B"];
// Com bairro depois (" · "), o número pode ser qualquer texto
const WORD_NUMBERS = ["Fundos", "Casa", "Sala 2 - fundos"];
const DISTRICTS = ["", "Centro", "Jardim Tropical", "Bela Vista"];

/** "Outro" + um nome que começa com tipo ("Av. Brasil") é lido com o tipo do nome */
const startsWithType = (name: string) => /^(rua|av\.?)\s/i.test(name);

function expectRoundTrip(parts: { streetType: string; streetName: string; number: string; neighborhood: string }) {
  const line = composeAddressLine(parts);
  const parsed = parseAddressLine(line);
  if (parts.streetType === "Outro" && startsWithType(parts.streetName)) {
    // Ainda volta exato quando o nome é um tipo seguido do resto ("Rua Nova")
    if (parsed.exact) expect(composeAddressLine(parsed.parts), line).toBe(line);
    return;
  }
  expect(parsed.exact, line).toBe(true);
  expect(parsed.parts, line).toEqual(parts);
  expect(composeAddressLine(parsed.parts)).toBe(line);
}

describe("parseAddressLine: ida e volta com composeAddressLine", () => {
  it("todas as combinações de tipo, número e bairro voltam iguais", () => {
    for (const streetType of STREET_TYPES) {
      for (const streetName of NAMES) {
        for (const number of NUMBERS) {
          for (const neighborhood of DISTRICTS) expectRoundTrip({ streetType, streetName, number, neighborhood });
        }
        for (const number of WORD_NUMBERS) expectRoundTrip({ streetType, streetName, number, neighborhood: "Centro" });
      }
    }
  });

  it("o tipo Outro fica fora do texto e volta como Outro", () => {
    const parts = { streetType: "Outro", streetName: "BR-364", number: "Km 10", neighborhood: "Zona Rural" };
    expect(composeAddressLine(parts)).toBe("BR-364, Km 10 · Zona Rural");
    expect(parseAddressLine("BR-364, Km 10 · Zona Rural")).toEqual({ parts, exact: true });
    expect(composeAddressLine({ ...parts, streetName: "Condomínio Ipê", number: "10", neighborhood: "Centro" })).toBe("Condomínio Ipê, 10 · Centro");
  });

  it("\"Outro\" salvo por extenso (versão anterior) é lido, mas não é exato", () => {
    expect(parseAddressLine("Outro BR-364, Km 10 · Zona Rural")).toEqual({
      parts: { streetType: "Outro", streetName: "BR-364", number: "Km 10", neighborhood: "Zona Rural" },
      exact: false,
    });
  });
});

describe("parseAddressLine: endereços digitados livres (antes dos campos)", () => {
  it.each([
    ["Rua Exemplo, 100 - Centro", { streetType: "Rua", streetName: "Exemplo", number: "100", neighborhood: "Centro" }],
    ["Av. Norte Sul, 1200 - Centro", { streetType: "Avenida", streetName: "Norte Sul", number: "1200", neighborhood: "Centro" }],
    ["Av. Exemplo, 2000", { streetType: "Avenida", streetName: "Exemplo", number: "2000", neighborhood: "" }],
    ["Av. Norte Sul, Centro", { streetType: "Avenida", streetName: "Norte Sul", number: "", neighborhood: "Centro" }],
    // Tipo abreviado de qualquer jeito
    ["Av Brasil, 100 - Centro", { streetType: "Avenida", streetName: "Brasil", number: "100", neighborhood: "Centro" }],
    ["AV. BRASIL, 100", { streetType: "Avenida", streetName: "BRASIL", number: "100", neighborhood: "" }],
    ["R Goiás, 10, Centro", { streetType: "Rua", streetName: "Goiás", number: "10", neighborhood: "Centro" }],
    // Cidade, estado e CEP no fim não vão para o bairro
    [
      "Av. 25 de Agosto, 5000 - Centro, Rolim de Moura - RO, 76940-000",
      { streetType: "Avenida", streetName: "25 de Agosto", number: "5000", neighborhood: "Centro" },
    ],
    ["Rua Exemplo, 100 - Centro, Rolim de Moura/RO", { streetType: "Rua", streetName: "Exemplo", number: "100", neighborhood: "Centro" }],
  ])("%s → campos, sem dizer que é exato", (line, parts) => {
    expect(parseAddressLine(line)).toEqual({ parts, exact: false });
  });

  it("texto antigo que já está no formato novo é exato", () => {
    expect(parseAddressLine("Rua das Obras, 50")).toEqual({
      parts: { streetType: "Rua", streetName: "das Obras", number: "50", neighborhood: "" },
      exact: true,
    });
  });

  it("vírgula no logradouro (texto livre) não é exato, mesmo voltando igual", () => {
    expect(parseAddressLine("Rua Curitiba, esquina").exact).toBe(false);
  });

  it("texto sem tipo na frente vai inteiro para o logradouro, como Outro", () => {
    const { parts, exact } = parseAddressLine("Ao lado da rodoviária");
    expect(exact).toBe(true);
    expect(parts).toEqual({ streetType: "Outro", streetName: "Ao lado da rodoviária", number: "", neighborhood: "" });
  });

  it("o endereço do print da prefeitura: rua, número e bairro ficam; cidade e CEPs saem", () => {
    const { parts, exact } = parseAddressLine("78987-000, Av. Curitiba, 4447 -Centro, Rolim de Moura -RO, 76940-000");
    expect(exact).toBe(false);
    expect(parts).toEqual({ streetType: "Avenida", streetName: "Curitiba", number: "4447", neighborhood: "Centro" });
  });

  it("espaço sobrando ou minúsculas no texto salvo não é exato (o original é guardado)", () => {
    expect(parseAddressLine(" Rua A, 10").exact).toBe(false);
    expect(parseAddressLine("rua a, 10").exact).toBe(false);
  });
});

describe("parseAddressLine: números salvos pelo formulário", () => {
  it.each([
    ["Rua Curitiba, 100 A · Centro", { streetType: "Rua", streetName: "Curitiba", number: "100 A", neighborhood: "Centro" }],
    ["Linha 184, Lote 5", { streetType: "Linha", streetName: "184", number: "Lote 5", neighborhood: "" }],
    ["Rua Curitiba, SN", { streetType: "Rua", streetName: "Curitiba", number: "SN", neighborhood: "" }],
    ["Rua Curitiba, nº 10", { streetType: "Rua", streetName: "Curitiba", number: "nº 10", neighborhood: "" }],
    ["Rua Curitiba, S/Nº", { streetType: "Rua", streetName: "Curitiba", number: "S/Nº", neighborhood: "" }],
    ["Rua Curitiba, S/Nº · Centro", { streetType: "Rua", streetName: "Curitiba", number: "S/Nº", neighborhood: "Centro" }],
    ["Rua Curitiba, Sem número", { streetType: "Rua", streetName: "Curitiba", number: "Sem número", neighborhood: "" }],
    ["Rua Curitiba, Fundos · Centro", { streetType: "Rua", streetName: "Curitiba", number: "Fundos", neighborhood: "Centro" }],
  ])("%s volta exato", (line, parts) => {
    expect(parseAddressLine(line)).toEqual({ parts, exact: true });
  });

  it("bairro depois da vírgula no texto antigo não vira número", () => {
    expect(parseAddressLine("Rua Curitiba, Centro")).toEqual({
      parts: { streetType: "Rua", streetName: "Curitiba", number: "", neighborhood: "Centro" },
      exact: false,
    });
    expect(parseAddressLine("Rua Exemplo, 100 - Centro").exact).toBe(false);
    expect(parseAddressLine("Rua Exemplo, 100, Centro").exact).toBe(false);
  });

  it("palavra no Número sem bairro depois é ambígua: lida como bairro, sem perder o texto", () => {
    const { parts, exact } = parseAddressLine("Rua Curitiba, Fundos");
    expect(exact).toBe(false);
    expect(composeAddressLine(parts)).toBe("Rua Curitiba · Fundos");
  });
});

describe("readTypedAddress: endereço inteiro escrito no Logradouro", () => {
  it("o texto do print: CEP de outra cidade na frente, cidade e CEP no fim", () => {
    expect(readTypedAddress("78987-000, Av. Curitiba, 4447 -Centro, Rolim de Moura -RO, 76940-000")).toEqual({
      street: "Av. Curitiba",
      typed: { streetType: "Avenida", streetName: "Curitiba" },
      number: "4447",
      neighborhood: "Centro",
      cep: "78987000",
    });
  });

  it.each([
    ["Av. Curitiba, 4447 -Centro", "Curitiba", "4447", "Centro", null],
    ["Av. Curitiba, 4447 - Centro, Rolim de Moura - RO, 76940-000", "Curitiba", "4447", "Centro", "76940000"],
    ["Avenida Curitiba, nº 4447, Centro", "Curitiba", "4447", "Centro", null],
    ["Av. Curitiba - Centro", "Curitiba", "", "Centro", null],
    ["Av. Curitiba, 4447", "Curitiba", "4447", "", null],
    ["Av. Curitiba, S/Nº - Centro", "Curitiba", "S/Nº", "Centro", null],
    ["Av. Curitiba, Rolim de Moura/RO, CEP 76.940-000", "Curitiba", "", "", "76940000"],
  ])("%s", (text, streetName, number, neighborhood, cep) => {
    expect(readTypedAddress(text)).toMatchObject({ typed: { streetType: "Avenida", streetName }, number, neighborhood, cep });
  });

  it("sem tipo na frente: a rua fica como foi escrita", () => {
    expect(readTypedAddress("Curitiba, 4447 -Centro")).toEqual({ street: "Curitiba", typed: null, number: "4447", neighborhood: "Centro", cep: null });
  });

  it("só o tipo na frente: separa o tipo", () => {
    expect(readTypedAddress("Av. Curitiba")).toEqual({ street: "Av. Curitiba", typed: { streetType: "Avenida", streetName: "Curitiba" }, number: "", neighborhood: "", cep: null });
  });

  it("só a rua (nada a separar): null", () => {
    for (const text of ["Curitiba", "Norte-Sul", "  Dom Pedro II ", "BR-364", "Rolim de Moura", "25 de Agosto"]) expect(readTypedAddress(text), text).toBeNull();
  });

  it("rua com o nome da cidade não perde o nome", () => {
    expect(readTypedAddress("Av. Rolim de Moura, 100")).toMatchObject({ typed: { streetType: "Avenida", streetName: "Rolim de Moura" }, number: "100" });
  });

  it("só o CEP escrito no Logradouro", () => {
    expect(readTypedAddress("76940-000")).toEqual({ street: "", typed: null, number: "", neighborhood: "", cep: "76940000" });
  });
});

describe("readTypedAddress: número no fim, sem vírgula", () => {
  const free = { streetType: "Rua", hasNumber: false };

  it.each([
    ["Av. Curitiba 4447", { streetType: "Avenida", streetName: "Curitiba" }, "4447"],
    ["Rua Goiás 1200", { streetType: "Rua", streetName: "Goiás" }, "1200"],
    ["Av. Curitiba nº 4447", { streetType: "Avenida", streetName: "Curitiba" }, "4447"],
    ["Rua 25 de Agosto 100", { streetType: "Rua", streetName: "25 de Agosto" }, "100"],
    ["Rua A 10", { streetType: "Rua", streetName: "A" }, "10"],
    ["Av. Curitiba 1200A", { streetType: "Avenida", streetName: "Curitiba" }, "1200A"],
    ["Av. Curitiba 12-B", { streetType: "Avenida", streetName: "Curitiba" }, "12-B"],
  ])("%s → número separado", (text, typed, number) => {
    expect(readTypedAddress(text, free)).toMatchObject({ typed, number });
  });

  it("sem tipo na frente, com o Tipo já escolhido: o número também sai do nome", () => {
    expect(readTypedAddress("Curitiba 4447", { streetType: "Avenida", hasNumber: false })).toEqual({
      street: "Curitiba",
      typed: null,
      number: "4447",
      neighborhood: "",
      cep: null,
    });
  });

  it("com bairro depois do traço: rua, número e bairro", () => {
    expect(readTypedAddress("Av. Curitiba 4447 - Centro", free)).toMatchObject({ street: "Av. Curitiba", number: "4447", neighborhood: "Centro" });
  });

  it("o número é parte do nome: Linha, Estrada, Rodovia e nome sem outra palavra ficam inteiros", () => {
    expect(readTypedAddress("Linha 184", free)).toMatchObject({ typed: { streetType: "Linha", streetName: "184" }, number: "" });
    expect(readTypedAddress("184", { streetType: "Linha", hasNumber: false })).toBeNull();
    expect(readTypedAddress("Travessa 2", free)).toMatchObject({ typed: { streetType: "Travessa", streetName: "2" }, number: "" });
    for (const text of ["BR-364", "BR 364", "Quadra 10", "25 de Agosto"]) expect(readTypedAddress(text, free), text).toBeNull();
    expect(readTypedAddress("Projetada 3", free)).toBeNull();
    expect(readTypedAddress("Rua 10 100", free)).toMatchObject({ typed: { streetType: "Rua", streetName: "10 100" }, number: "" });
  });

  it("Número já preenchido: o número do nome fica onde está (nada se perde)", () => {
    expect(readTypedAddress("Curitiba 4447", { streetType: "Avenida", hasNumber: true })).toBeNull();
    expect(readTypedAddress("Av. Curitiba 4447", { streetType: "Rua", hasNumber: true })).toMatchObject({ typed: { streetName: "Curitiba 4447" }, number: "" });
  });

  it("readAddressText sempre responde: o texto todo é a rua quando não há o que separar", () => {
    expect(readAddressText("Curitiba")).toEqual({ street: "Curitiba", typed: null, number: "", neighborhood: "", cep: null });
    expect(readAddressText("Av. Curitiba 4447 76940-000")).toMatchObject({ typed: { streetName: "Curitiba" }, number: "4447", cep: "76940000" });
  });
});

describe("readTypedAddress: número com palavras em volta", () => {
  const free = { streetType: "Rua", hasNumber: false };

  it.each([
    // Traço antes do número: o número não vira bairro
    ["Av. Curitiba - 4447", "4447", ""],
    ["Av. Curitiba - 4447 - Centro", "4447", "Centro"],
    ["Av. Curitiba – 4447, Centro", "4447", "Centro"],
    ["Av. Curitiba - nº 4447", "4447", ""],
    ["Av. Curitiba - S/N - Centro", "S/N", "Centro"],
    // Marca do número sem o "º"
    ["Av. Curitiba n 4447", "4447", ""],
    ["Av. Curitiba no 4447", "4447", ""],
    ["Av. Curitiba n. 4447", "4447", ""],
    ["Av. Curitiba número 4447", "4447", ""],
    ["Av. Curitiba, número 4447", "4447", ""],
    ["Av. Curitiba, n 4447 - Centro", "4447", "Centro"],
    // Sem número, sem vírgula
    ["Av. Curitiba S/N", "S/N", ""],
    ["Av. Curitiba s/nº", "s/nº", ""],
    ["Av. Curitiba SN", "SN", ""],
    // Bairro ou complemento depois do número, sem traço nem vírgula
    ["Av. Curitiba 4447 Centro", "4447", "Centro"],
    ["Av. Curitiba 4447 Jardim Tropical", "4447", "Jardim Tropical"],
    ["Av. Curitiba S/N Centro", "S/N", "Centro"],
    ["Av. Curitiba 4447 apto 2", "4447 apto 2", ""],
    ["Av. Curitiba 4447 sala 3", "4447 sala 3", ""],
    ["Av. Curitiba 4447 fundos", "4447 fundos", ""],
    ["Av. Curitiba 4447 B", "4447 B", ""],
  ])("%s → Curitiba, número %s, bairro %s", (text, number, neighborhood) => {
    const line = readTypedAddress(text, free);
    expect(line?.typed, text).toEqual({ streetType: "Avenida", streetName: "Curitiba" });
    expect(line?.number, text).toBe(number);
    expect(line?.neighborhood, text).toBe(neighborhood);
  });

  it("o que vem depois do traço sem número continua sendo o bairro", () => {
    expect(readTypedAddress("Rua X - Centro", free)).toMatchObject({ typed: { streetName: "X" }, number: "", neighborhood: "Centro" });
    expect(readTypedAddress("Av. Curitiba - 10 de Abril", free)).toMatchObject({ number: "", neighborhood: "10 de Abril" });
  });

  it("número que é parte do nome continua no nome", () => {
    expect(readTypedAddress("Rua 7 de Setembro 100", free)).toMatchObject({ typed: { streetName: "7 de Setembro" }, number: "100", neighborhood: "" });
    expect(readTypedAddress("Av. 7 de Setembro", free)).toMatchObject({ typed: { streetName: "7 de Setembro" }, number: "" });
    expect(readTypedAddress("Linha 184 S/N", free)).toMatchObject({ typed: { streetType: "Linha", streetName: "184" }, number: "S/N" });
    expect(readTypedAddress("Linha 184 Lado Norte", free)).toMatchObject({ typed: { streetName: "184 Lado Norte" }, number: "" });
    expect(readTypedAddress("Rua Projetada 3 Centro", free)).toMatchObject({ typed: { streetName: "Projetada 3 Centro" }, number: "" });
    expect(readTypedAddress("Rua 10 100", free)).toMatchObject({ typed: { streetName: "10 100" }, number: "" });
  });

  it("texto antigo salvo com traço antes do número também é lido assim", () => {
    expect(parseAddressLine("Av. Curitiba - 4447 - Centro").parts).toEqual({ streetType: "Avenida", streetName: "Curitiba", number: "4447", neighborhood: "Centro" });
  });
});

describe("readDoorFirst", () => {
  it("número no começo, com o resto como bairro ou complemento", () => {
    expect(readDoorFirst("4447")).toEqual({ number: "4447", neighborhood: "" });
    expect(readDoorFirst("nº 4447, Centro")).toEqual({ number: "4447", neighborhood: "Centro" });
    expect(readDoorFirst("4447 Centro")).toEqual({ number: "4447", neighborhood: "Centro" });
    expect(readDoorFirst("4447 apto 2")).toEqual({ number: "4447 apto 2", neighborhood: "" });
  });

  it("bairro depois de traço, vírgula ou só espaço; \"10 de Abril\" não é número + bairro", () => {
    expect(readDoorFirst("4447 - Centro")).toEqual({ number: "4447", neighborhood: "Centro" });
    expect(readDoorFirst("4447 Cidade Alta")).toEqual({ number: "4447", neighborhood: "Cidade Alta" });
    expect(readDoorFirst("10 de Abril")).toBeNull();
  });

  it("não começa com número, ou o resto não é bairro nem complemento: null", () => {
    for (const text of ["Centro", "10 de Abril", "4447 1200", "1234567", "Santo Antônio", "4447 Quadra 10 Lote 5 Fundos"]) expect(readDoorFirst(text), text).toBeNull();
  });
});

describe("stripCityAndCep: a cidade no começo", () => {
  it.each(["Rolim de Moura - RO, 76940-000", "Rolim de Moura/RO 76940-000", "76940-000 Rolim de Moura RO", "rolim de moura - rondônia, 76940-000"])(
    "%s → só o CEP",
    (text) => {
      expect(stripCityAndCep(text)).toEqual({ rest: "", ceps: ["76940000"] });
    },
  );

  it("a avenida com o nome da cidade fica", () => {
    expect(stripCityAndCep("Av. Rolim de Moura, 100").rest).toBe("Av. Rolim de Moura, 100");
    expect(stripCityAndCep("Rolim de Moura, 100").rest).toBe("Rolim de Moura, 100");
    // Sem CEP, só a cidade com o estado: fica o nome (pode ser a avenida)
    expect(stripCityAndCep("Rolim de Moura - RO").rest).toBe("Rolim de Moura");
  });

  it("isCityOnly: só a cidade e/ou o estado", () => {
    for (const text of ["Rolim de Moura", "rolim de moura ro", "Rolim de Moura/RO", "RO", "Rondônia"]) expect(isCityOnly(text), text).toBe(true);
    for (const text of ["Av. Rolim de Moura", "Rolim de Moura 100", "Curitiba"]) expect(isCityOnly(text), text).toBe(false);
  });
});

describe("looksLikeAddress: o que foi escrito no campo do CEP", () => {
  it("uma tecla errada ou só cidade e CEP: continua sendo o CEP", () => {
    for (const text of ["7694O", "7694O-000", "76940,", "76940,000", "76940;000", "Rolim de Moura - RO, 76940-000", "76940-000 Rolim de Moura RO", "Rolim de Moura 76940-000", "76940-000 RO", "CEP 76940-000", "4447 76940-000"]) {
      expect(looksLikeAddress(text), text).toBe(false);
    }
  });

  it("palavra de verdade, ou letras num campo sem algarismo: é endereço", () => {
    for (const text of ["R", "Av", "Av. Curitiba, 4447", "78987-000, Av. Curitiba", "Curitiba 4447 76940-000"]) expect(looksLikeAddress(text), text).toBe(true);
  });
});

describe("splitTrailingDoor", () => {
  it("número de porta separado por espaço, com letra ou traço", () => {
    expect(splitTrailingDoor("Av. Curitiba 4447", "Rua")).toEqual({ street: "Av. Curitiba", number: "4447", neighborhood: "" });
    expect(splitTrailingDoor("Curitiba  4447 ", "Outro")).toEqual({ street: "Curitiba", number: "4447", neighborhood: "" });
    for (const text of ["Av. Curitiba", "BR-364", "Curitiba 1234567"]) expect(splitTrailingDoor(text, "Rua"), text).toBeNull();
  });

  it("tipo com número no nome (escrito ou escolhido): fica inteiro", () => {
    for (const type of ["Linha", "Estrada", "Rodovia"]) expect(splitTrailingDoor("Projeto Norte 5", type), type).toBeNull();
    expect(splitTrailingDoor("Estrada do Ouro 15", "Rua")).toBeNull();
    expect(splitTrailingDoor("Rod. Norte 5", "Rua")).toBeNull();
  });
});

describe("splitTypedStreet: tipo digitado no Logradouro", () => {
  it.each([
    ["Avenida Curitiba", "Avenida", "Curitiba"],
    ["Av. Curitiba", "Avenida", "Curitiba"],
    ["av curitiba", "Avenida", "curitiba"],
    ["Av.Curitiba", "Avenida", "Curitiba"],
    ["R. Goiás", "Rua", "Goiás"],
    ["Rua  Norte   Sul", "Rua", "Norte Sul"],
    ["Tv. Ipê", "Travessa", "Ipê"],
    ["Rod. RO-010", "Rodovia", "RO-010"],
    ["Pç. da Bíblia", "Praça", "da Bíblia"],
    ["Linha 184", "Linha", "184"],
  ])("%s → %s + %s", (text, streetType, streetName) => {
    expect(splitTypedStreet(text)).toEqual({ streetType, streetName });
  });

  it("sem tipo no começo (ou só o tipo): null", () => {
    for (const text of ["Curitiba", "25 de Agosto", "Dr. Fulano", "Avenida", "Ruas Novas", "", "  "]) expect(splitTypedStreet(text), text).toBeNull();
  });
});

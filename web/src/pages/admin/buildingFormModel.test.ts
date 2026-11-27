import { describe, expect, it } from "vitest";
import { CITY_CENTER } from "@/config/city";
import { readTypedAddress } from "@/domain/addressLine";
import {
  addressStart,
  addressToSave,
  buildingPayload,
  cepFill,
  gpsFill,
  typedAddressFill,
  pointError,
  POINT_MISSING,
  POINT_OUTSIDE,
  streetNameError,
  type AddressFields,
  type BuildingValues,
} from "./buildingFormModel";

const EMPTY: AddressFields = { streetType: "Rua", streetName: "", number: "", neighborhood: "" };

describe("endereço salvo × campos", () => {
  it("unidade nova começa com Rua e campos vazios", () => {
    expect(addressStart(undefined)).toEqual({ fields: EMPTY, saved: null, legacy: false });
  });

  it("endereço no formato novo abre nos campos e volta igual", () => {
    const start = addressStart("Avenida Curitiba, 4447 · Centro");
    expect(start.legacy).toBe(false);
    expect(start.fields).toEqual({ streetType: "Avenida", streetName: "Curitiba", number: "4447", neighborhood: "Centro" });
    expect(addressToSave(start, start.fields)).toBe("Avenida Curitiba, 4447 · Centro");
  });

  it("endereço antigo sem mexer nos campos: salva o texto original, byte a byte", () => {
    const start = addressStart("Rua Exemplo, 100 - Centro");
    expect(start.legacy).toBe(true);
    expect(addressToSave(start, { ...start.fields })).toBe("Rua Exemplo, 100 - Centro");
    expect(streetNameError(start, start.fields)).toBeNull();
  });

  it("endereço antigo com campo alterado: salva no formato novo", () => {
    const start = addressStart("Rua Exemplo, 100 - Centro");
    expect(addressToSave(start, { ...start.fields, number: "101" })).toBe("Rua Exemplo, 101 · Centro");
  });

  it("mexer e voltar ao que era conta como intocado", () => {
    const start = addressStart("Av. Norte Sul, Centro");
    expect(addressToSave(start, { ...start.fields, number: "" })).toBe("Av. Norte Sul, Centro");
  });

  it("logradouro obrigatório e endereço com até 255 caracteres", () => {
    const start = addressStart(null);
    expect(streetNameError(start, EMPTY)).toBe("Informe o logradouro");
    expect(streetNameError(start, { ...EMPTY, streetName: "   " })).toBe("Informe o logradouro");
    expect(streetNameError(start, { ...EMPTY, streetName: "Curitiba" })).toBeNull();
    expect(streetNameError(start, { ...EMPTY, streetName: "x".repeat(160), neighborhood: "y".repeat(120) })).toMatch(/255/);
  });
});

describe("pointError", () => {
  it("sem ponto, fora e dentro do município", () => {
    expect(pointError(null)).toBe(POINT_MISSING);
    expect(pointError({ lat: -11.4329, lng: -61.4473 })).toBe(POINT_OUTSIDE);
    expect(pointError(CITY_CENTER)).toBeNull();
  });

  it("as mensagens dizem o que fazer", () => {
    expect(POINT_MISSING).toBe("Marque no mapa onde fica a unidade");
    expect(POINT_OUTSIDE).toBe("Este ponto fica fora de Rolim de Moura. Marque dentro da linha tracejada.");
  });
});

describe("cepFill", () => {
  const fromCep = { streetType: "Avenida", streetName: "Curitiba", neighborhood: "Centro" };

  it("preenche os campos vazios", () => {
    expect(cepFill(EMPTY, {}, fromCep)).toEqual(fromCep);
  });

  it("não escreve sobre o que a pessoa digitou (o tipo acompanha o logradouro)", () => {
    const typed = { ...EMPTY, streetType: "Travessa", streetName: "Ipê", neighborhood: "Jardim" };
    expect(cepFill(typed, {}, fromCep)).toEqual({});
  });

  it("troca o que o CEP anterior tinha preenchido", () => {
    const before = { ...EMPTY, ...fromCep };
    expect(cepFill(before, fromCep, { streetType: "Rua", streetName: "Goiás", neighborhood: "" })).toEqual({ streetType: "Rua", streetName: "Goiás" });
  });

  it("CEP geral (sem rua) não mexe em nada", () => {
    expect(cepFill(EMPTY, {}, { neighborhood: null })).toEqual({});
  });
});

describe("gpsFill", () => {
  const found = { streetType: "Avenida", streetName: "Norte Sul", number: "1200", neighborhood: "Centro" };

  it("preenche só os campos vazios", () => {
    expect(gpsFill(EMPTY, found)).toEqual(found);
    expect(gpsFill({ ...EMPTY, number: "99", neighborhood: "Jardim" }, found)).toEqual({ streetType: "Avenida", streetName: "Norte Sul" });
  });

  it("o número só vem junto com a rua do GPS (ou com a mesma rua já digitada)", () => {
    // "1200" é da Norte Sul: não serve para a Ipê que a pessoa digitou
    expect(gpsFill({ ...EMPTY, streetType: "Travessa", streetName: "Ipê" }, found)).toEqual({ neighborhood: "Centro" });
    expect(gpsFill({ ...EMPTY, streetType: "Avenida", streetName: " norte  sul " }, found)).toEqual({ number: "1200", neighborhood: "Centro" });
  });

  it("número que vem null não preenche", () => {
    expect(gpsFill(EMPTY, { streetName: "Goiás", number: null })).toEqual({ streetType: "Rua", streetName: "Goiás" });
  });

  it("dado de fora que não é texto não entra (o 1200 numérico quebraria os campos)", () => {
    expect(gpsFill(EMPTY, { streetType: "Avenida", streetName: "Norte Sul", number: 1200, neighborhood: {} })).toEqual({
      streetType: "Avenida",
      streetName: "Norte Sul",
    });
  });
});

describe("typedAddressFill", () => {
  const line = readTypedAddress("78987-000, Av. Curitiba, 4447 -Centro, Rolim de Moura -RO, 76940-000")!;

  it("o endereço do print: tipo, rua, número e bairro nos seus campos", () => {
    expect(typedAddressFill({ ...EMPTY, streetName: "qualquer" }, line)).toEqual({
      streetType: "Avenida",
      streetName: "Curitiba",
      number: "4447",
      neighborhood: "Centro",
    });
  });

  it("número e bairro já digitados ficam; com Outro, o tipo escrito fica no nome", () => {
    expect(typedAddressFill({ ...EMPTY, number: "10", neighborhood: "Jardim" }, line)).toEqual({ streetType: "Avenida", streetName: "Curitiba" });
    expect(typedAddressFill({ ...EMPTY, streetType: "Outro" }, line)).toEqual({ streetName: "Av. Curitiba", number: "4447", neighborhood: "Centro" });
  });
});

describe("buildingPayload", () => {
  const values: BuildingValues & { point: { lat: number; lng: number } } = {
    ...EMPTY,
    streetType: "Avenida",
    streetName: "Curitiba",
    number: "4447",
    neighborhood: "Centro",
    name: "UBS Curitiba",
    type: "PUBLIC",
    point: { lat: -11.7183, lng: -61.7782 },
    phones: [{ type: "MOBILE", number: "(69) 99999-0000" }],
    openingHours: "",
    ownerIds: [],
    isOpen: true,
    isOnDuty: false,
    active: true,
  };

  it("tipo Outro fica fora do endereço salvo (e do teto de tamanho)", () => {
    const outro = { ...values, streetType: "Outro", streetName: "BR-364", number: "Km 10", neighborhood: "Zona Rural" };
    expect(buildingPayload(addressStart(null), outro).address).toBe("BR-364, Km 10 · Zona Rural");
    expect(addressStart("BR-364, Km 10 · Zona Rural")).toMatchObject({ legacy: false, fields: { streetType: "Outro", streetName: "BR-364" } });
  });

  it("monta o endereço em uma linha, sem CEP, e limpa o telefone", () => {
    expect(buildingPayload(addressStart(null), values)).toEqual({
      name: "UBS Curitiba",
      type: "PUBLIC",
      address: "Avenida Curitiba, 4447 · Centro",
      lat: -11.7183,
      lng: -61.7782,
      phones: [{ type: "MOBILE", number: "69999990000" }],
      openingHours: null,
      ownerIds: [],
      isOpen: true,
      isOnDuty: false,
      active: true,
    });
  });
});

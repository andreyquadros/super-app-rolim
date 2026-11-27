import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CITY_BOUNDARY, CITY_CENTER } from "@/config/city";
import { STREET_TYPES } from "@/domain/catalog";
import type { LatLng } from "@/domain/geo";
import type { BuildingType } from "@/domain/types";
import { composeAddressLine } from "@/domain/addressLine";
import { addressStart, buildingPayload, MAX_ADDRESS_LENGTH, MIN_ADDRESS_LENGTH, type BuildingValues } from "./buildingFormModel";
import { buildingErrors, BUILDING_TYPES, MAX_PHONES, NAME_MAX_LENGTH, NAME_MIN_LENGTH, OPENING_HOURS_MAX_LENGTH } from "./buildingRules";

// As regras do banco, lidas do próprio firestore.rules: se um limite mudar lá, este teste acusa
const RULES = readFileSync(new URL("../../../../firestore.rules", import.meta.url), "utf8");
const VALID_BUILDING = /function validBuilding\(d\) \{([\s\S]*?)\n {4}\}/.exec(RULES)?.[1] ?? "";
/** Retângulo do município em inMunicipality (firestore.rules) */
const BOX = (() => {
  const [, latMin, latMax, lngMin, lngMax] = /lat >= (-?[\d.]+) && lat <= (-?[\d.]+)\s*&& lng >= (-?[\d.]+) && lng <= (-?[\d.]+)/.exec(RULES) ?? [];
  return { latMin: Number(latMin), latMax: Number(latMax), lngMin: Number(lngMin), lngMax: Number(lngMax) };
})();
const ALLOWED_KEYS = ["name", "type", "address", "lat", "lng", "isOpen", "isOnDuty", "ownerIds", "phones", "openingHours", "active", "createdAt", "updatedAt"];

/** validBuilding, campo a campo, sobre o que saveBuilding grava (os textos já aparados) */
function passesRules(doc: ReturnType<typeof buildingPayload>): boolean {
  const str = (v: unknown, min: number, max: number) => typeof v === "string" && v.length >= min && v.length <= max;
  return (
    Object.keys(doc).every((key) => ALLOWED_KEYS.includes(key)) &&
    str(doc.name, 2, 200) &&
    BUILDING_TYPES.includes(doc.type) &&
    str(doc.address.trim(), 3, 255) &&
    doc.lat >= BOX.latMin &&
    doc.lat <= BOX.latMax &&
    doc.lng >= BOX.lngMin &&
    doc.lng <= BOX.lngMax &&
    (doc.type !== "PUBLIC" || doc.ownerIds.length === 0) &&
    doc.phones.length <= 5 &&
    (doc.openingHours === null || doc.openingHours.length <= 120)
  );
}

describe("os limites do formulário são os de validBuilding", () => {
  it("cada número de firestore.rules tem a sua constante", () => {
    expect(VALID_BUILDING).toContain(`isStr(d.name, ${NAME_MIN_LENGTH}, ${NAME_MAX_LENGTH})`);
    expect(VALID_BUILDING).toContain(`isStr(d.address, ${MIN_ADDRESS_LENGTH}, ${MAX_ADDRESS_LENGTH})`);
    expect(VALID_BUILDING).toContain(`optStr(d.get('openingHours', null), ${OPENING_HOURS_MAX_LENGTH})`);
    expect(VALID_BUILDING).toContain(`d.phones.size() <= ${MAX_PHONES}`);
    expect(VALID_BUILDING).toContain(`d.type in [${BUILDING_TYPES.map((t) => `'${t}'`).join(", ")}]`);
    expect(VALID_BUILDING).toContain(`hasOnly([${ALLOWED_KEYS.map((k) => `'${k}'`).join(", ")}])`);
  });

  it("o polígono do município cabe no retângulo das regras (ponto aceito no app é aceito no banco)", () => {
    expect(Number.isFinite(BOX.latMin)).toBe(true);
    for (const [lng, lat] of CITY_BOUNDARY) {
      expect(lat).toBeGreaterThanOrEqual(BOX.latMin);
      expect(lat).toBeLessThanOrEqual(BOX.latMax);
      expect(lng).toBeGreaterThanOrEqual(BOX.lngMin);
      expect(lng).toBeLessThanOrEqual(BOX.lngMax);
    }
  });
});

const base = (overrides: Partial<BuildingValues>): BuildingValues => ({
  name: "UBS Centro",
  type: "PUBLIC",
  streetType: "Rua",
  streetName: "Curitiba",
  number: "",
  neighborhood: "",
  point: CITY_CENTER,
  phones: [],
  openingHours: "",
  ownerIds: [],
  isOpen: true,
  isOnDuty: false,
  active: true,
  ...overrides,
});
const NEW = addressStart(null);

describe("buildingErrors: casos que o banco recusava", () => {
  it("tipo Outro com logradouro curto: erro no Logradouro; com número, vale", () => {
    expect(buildingErrors(NEW, base({ streetType: "Outro", streetName: "BR" })).streetName).toBe("Endereço curto demais: complete o logradouro.");
    expect(buildingErrors(NEW, base({ streetType: "Outro", streetName: "A" })).streetName).toBe("Endereço curto demais: complete o logradouro.");
    expect(buildingErrors(NEW, base({ streetType: "Outro", streetName: "BR", number: "1" }))).toEqual({});
    expect(buildingErrors(NEW, base({ streetType: "Rua", streetName: "A" }))).toEqual({});
  });

  it("nome de 2 a 200 caracteres (aparado) e horário até 120", () => {
    expect(buildingErrors(NEW, base({ name: "" })).name).toBe("Informe o nome");
    expect(buildingErrors(NEW, base({ name: " A " })).name).toBe("Nome curto demais: use pelo menos 2 letras");
    expect(buildingErrors(NEW, base({ name: "x".repeat(201) })).name).toBe("Nome longo demais: use até 200 caracteres");
    expect(buildingErrors(NEW, base({ name: ` ${"x".repeat(200)} ` }))).toEqual({});
    expect(buildingErrors(NEW, base({ openingHours: "h".repeat(121) })).openingHours).toBe("Horário longo demais: use até 120 caracteres");
    expect(buildingErrors(NEW, base({ openingHours: ` ${"h".repeat(120)} ` }))).toEqual({});
  });

  it("telefones: no máximo 5, cada um válido", () => {
    const phone = { type: "MOBILE" as const, number: "(69) 99999-0000" };
    expect(buildingErrors(NEW, base({ phones: Array(5).fill(phone) }))).toEqual({});
    expect(buildingErrors(NEW, base({ phones: Array(6).fill(phone) })).phones).toBe("Até 5 telefones");
    expect(buildingErrors(NEW, base({ phones: [phone, { ...phone, number: "123" }] }))).toEqual({ "phones.1.number": "Telefone inválido" });
  });

  it("tipo de cadastro desconhecido (dado antigo) não vai para o banco", () => {
    expect(buildingErrors(NEW, base({ type: "HOSPITAL" as BuildingType })).type).toBe("Escolha o tipo");
  });
});

// Valores de propósito nas bordas dos limites
const NAMES = ["", " ", "A", "AB", "  UBS  ", "x".repeat(200), ` ${"x".repeat(200)} `, "x".repeat(201)];
const STREETS = ["", " ", "A", "BR", "Curitiba", "x".repeat(160)];
const NUMBERS = ["", "1", "4447", "x".repeat(20)];
const DISTRICTS = ["", "Centro", "y".repeat(120)];
const HOURS = ["", "  ", "h".repeat(120), ` ${"h".repeat(120)} `, "h".repeat(121)];
const POINTS: Array<LatLng | null> = [null, CITY_CENTER, { lat: -11.438, lng: -61.447 }, { lat: -11.9, lng: -62.0 }];
const PHONES = [0, 5, 6].map((n) => Array(n).fill({ type: "LANDLINE", number: "(69) 3442-0000" }));
const SAVED = [null, "Rua Exemplo, 100 - Centro", composeAddressLine({ streetType: "Avenida", streetName: "Curitiba", number: "4447", neighborhood: "Centro" })];

/** Sorteio com semente fixa: o mesmo conjunto de casos a cada execução */
function seeded(seed: number) {
  let state = seed;
  return <T,>(items: readonly T[]): T => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    // Os bits altos (os baixos deste gerador se repetem cedo)
    return items[Math.floor((state / 2 ** 31) * items.length)];
  };
}

/**
 * Todo endereço (tipo × rua × número × bairro) com o resto válido e, mais 3
 * vezes, com o resto sorteado; e todo o resto (nome × horário × telefones ×
 * tipo × responsáveis × ponto) com um endereço válido.
 */
function* combinations(): Generator<{ saved: string | null; values: BuildingValues }> {
  const pick = seeded(2026);
  for (const saved of SAVED)
    for (const streetType of STREET_TYPES)
      for (const streetName of STREETS)
        for (const number of NUMBERS)
          for (const neighborhood of DISTRICTS) {
            const address = { streetType, streetName, number, neighborhood };
            yield { saved, values: base(address) };
            for (let round = 0; round < 3; round += 1) {
              const rest = { name: pick(NAMES), type: pick(BUILDING_TYPES), ownerIds: pick([[], ["dono"]]) };
              yield { saved, values: base({ ...address, ...rest, openingHours: pick(HOURS), point: pick(POINTS), phones: pick(PHONES) }) };
            }
          }
  for (const name of NAMES)
    for (const openingHours of HOURS)
      for (const phones of PHONES)
        for (const type of BUILDING_TYPES)
          for (const ownerIds of [[], ["dono"]])
            for (const point of POINTS) yield { saved: null, values: base({ name, openingHours, phones, type, ownerIds, point }) };
}

describe("buildingErrors × validBuilding (propriedade)", () => {
  it("sempre que o formulário aceita, o que vai para o banco passa nas regras", () => {
    let accepted = 0;
    for (const { saved, values } of combinations()) {
      const start = addressStart(saved);
      const startValues = saved ? { ...values, ...start.fields } : values;
      for (const candidate of [values, startValues]) {
        if (Object.keys(buildingErrors(start, candidate)).length > 0 || !candidate.point) continue;
        accepted += 1;
        const doc = buildingPayload(start, { ...candidate, point: candidate.point });
        expect(passesRules(doc), JSON.stringify({ saved, candidate })).toBe(true);
      }
    }
    // A amostra tem casos aceitos de sobra (não passa por não testar nada)
    expect(accepted).toBeGreaterThan(1000);
  });
});

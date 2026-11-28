import { describe, expect, it } from "vitest";
import { canHandle, isMineToHandle } from "./handling";

describe("canHandle", () => {
  it("problema na rua sem secretaria: qualquer servidor", () => {
    expect(canHandle({ kind: "issues", buildingId: null }, true, ["ubs"])).toBe(true);
    expect(canHandle({ kind: "issues", buildingId: null }, true, [])).toBe(true);
  });

  it("com secretaria: só a equipe dela e o administrador", () => {
    expect(canHandle({ kind: "issues", buildingId: "ubs" }, true, ["ubs"])).toBe(true);
    expect(canHandle({ kind: "issues", buildingId: "hosp" }, true, ["ubs"])).toBe(false);
    expect(canHandle({ kind: "issues", buildingId: "hosp" }, true, null)).toBe(true);
  });

  it("ouvidoria: só a unidade", () => {
    expect(canHandle({ kind: "ombudsman", buildingId: "ubs" }, true, ["ubs"])).toBe(true);
    expect(canHandle({ kind: "ombudsman", buildingId: "hosp" }, true, ["ubs"])).toBe(false);
  });

  it("quem não é da equipe não responde", () => {
    expect(canHandle({ kind: "issues", buildingId: null }, false, null)).toBe(false);
  });

  it("'Que eu atendo' junta as unidades da pessoa e os pedidos sem secretaria", () => {
    expect(isMineToHandle({ kind: "issues", buildingId: null }, ["ubs"])).toBe(true);
    expect(isMineToHandle({ kind: "issues", buildingId: "ubs" }, ["ubs"])).toBe(true);
    expect(isMineToHandle({ kind: "issues", buildingId: "hosp" }, ["ubs"])).toBe(false);
  });
});

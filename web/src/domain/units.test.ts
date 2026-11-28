import { describe, expect, it } from "vitest";
import { isSecretariat, unitOptions } from "./units";

describe("secretarias primeiro", () => {
  it("reconhece o nome por extenso e as siglas SEM…", () => {
    expect(isSecretariat("Secretaria Municipal de Meio Ambiente - SEMMADU")).toBe(true);
    expect(isSecretariat("SEMED")).toBe(true);
    expect(isSecretariat("SEMUSA (Saúde)")).toBe(true);
    expect(isSecretariat("UBS Centro")).toBe(false);
    expect(isSecretariat("Escola Municipal Sempre Viva")).toBe(false);
  });

  it("agrupa só quando há secretarias e outras unidades", () => {
    const units = [
      { id: "ubs", name: "UBS Centro" },
      { id: "semed", name: "SEMED" },
    ];
    expect(unitOptions(units)).toEqual([
      { group: "Secretarias", items: [{ value: "semed", label: "SEMED" }] },
      { group: "Outras unidades", items: [{ value: "ubs", label: "UBS Centro" }] },
    ]);
    expect(unitOptions([units[1]])).toEqual([{ value: "semed", label: "SEMED" }]);
  });
});

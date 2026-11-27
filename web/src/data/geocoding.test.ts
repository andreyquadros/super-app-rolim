import { describe, expect, it } from "vitest";
import { addressFromNominatim } from "./geocoding";

describe("addressFromNominatim", () => {
  it("separa logradouro e ignora a cidade como bairro", () => {
    const result = addressFromNominatim(
      { road: "Avenida Porto Alegre", city_district: "Rolim de Moura", house_number: "1234" },
      "Rolim de Moura",
    );
    expect(result).toEqual({ streetType: "Avenida", streetName: "Porto Alegre", number: "1234" });
  });

  it("usa o bairro quando o OpenStreetMap informa", () => {
    expect(addressFromNominatim({ road: "Rua A", suburb: "Centro" }, "Rolim de Moura").neighborhood).toBe("Centro");
  });

  it("compara o nome da cidade sem acentos", () => {
    expect(addressFromNominatim({ city_district: "São Paulo" }, "Sao Paulo").neighborhood).toBeUndefined();
  });

  it("aceita só texto: número, objeto e lixo do serviço ficam de fora", () => {
    expect(addressFromNominatim({ road: "Avenida Norte Sul", house_number: 1200, suburb: {} }, "Rolim de Moura")).toEqual({
      streetType: "Avenida",
      streetName: "Norte Sul",
    });
    expect(addressFromNominatim({ road: 7, pedestrian: " Calçadão\u0000 ", house_number: " 12 ", neighbourhood: ["x"], quarter: "Centro" }, "Rolim de Moura")).toEqual({
      streetType: "Rua",
      streetName: "Calçadão",
      number: "12",
      neighborhood: "Centro",
    });
    expect(addressFromNominatim({ house_number: "1".repeat(50) }, "Rolim de Moura").number).toHaveLength(20);
    expect(addressFromNominatim(null)).toEqual({});
    expect(addressFromNominatim("texto")).toEqual({});
  });
});

import { describe, expect, it } from "vitest";
import type { LatLng } from "@/domain/geo";
import { createUnseenChanges } from "./seenPin";

const A: LatLng = { lat: -11.7249, lng: -61.7908 };
const B: LatLng = { lat: -11.7183493, lng: -61.7782742 };
const C: LatLng = { lat: -11.73, lng: -61.77 };
const LOOK = 800;

describe("createUnseenChanges", () => {
  it("nada mudou sozinho: ela vê o marcador de agora, e ele parado não pede conferência", () => {
    const unseen = createUnseenChanges(LOOK);
    const seen = unseen.snapshot(A, 0);
    expect(seen).toEqual({ points: [A], fills: 0 });
    expect(unseen.changedSince(seen, A)).toBe(false);
    expect(unseen.changedSince(seen, B)).toBe(true);
  });

  it("marcador movido há pouco: o de antes também conta, até o tempo de olhar", () => {
    const unseen = createUnseenChanges(LOOK);
    unseen.pinMoved(A, 1000);
    expect(unseen.snapshot(B, 1000 + LOOK - 1).points).toEqual([A, B]);
    expect(unseen.changedSince(unseen.snapshot(B, 1100), B)).toBe(true);
    expect(unseen.snapshot(B, 1000 + LOOK).points).toEqual([B]);
  });

  it("dois movimentos seguidos: vale o ponto de antes do primeiro", () => {
    const unseen = createUnseenChanges(LOOK);
    unseen.pinMoved(A, 0);
    unseen.pinMoved(B, 500);
    expect(unseen.snapshot(C, 1200).points).toEqual([A, C]);
    expect(unseen.snapshot(C, 1300).points).toEqual([C]);
  });

  it("sem marcador antes da busca: ela pode não estar vendo marcador nenhum", () => {
    const unseen = createUnseenChanges(LOOK);
    unseen.pinMoved(null, 0);
    expect(unseen.snapshot(B, 10).points).toEqual([null, B]);
    unseen.pinMoved(B, 100);
    // Sem marcador antes do primeiro movimento: o null não vira o ponto do segundo
    expect(unseen.snapshot(C, 200).points).toEqual([null, C]);
  });

  it("o marcador tirado (rua não achada) nunca pede conferência: o Salvar pede o ponto", () => {
    const unseen = createUnseenChanges(LOOK);
    expect(unseen.changedSince(unseen.snapshot(A, 0), null)).toBe(false);
  });

  it("ela mesma pôs o marcador: o movimento de antes não conta mais", () => {
    const unseen = createUnseenChanges(LOOK);
    unseen.pinMoved(A, 0);
    unseen.placedByHer();
    expect(unseen.snapshot(C, 100).points).toEqual([C]);
  });

  it("campos preenchidos pelo mapa depois do toque, ou logo antes dele: ela confere", () => {
    const unseen = createUnseenChanges(LOOK);
    const before = unseen.snapshot(A, 0);
    unseen.filled(100);
    expect(unseen.changedSince(before, A)).toBe(true);
    // Toque 300 ms depois do preenchimento: ainda não deu para ler o número
    expect(unseen.changedSince(unseen.snapshot(A, 400), A)).toBe(true);
    // Passado o tempo de olhar, vale como visto
    expect(unseen.changedSince(unseen.snapshot(A, 100 + LOOK), A)).toBe(false);
  });

  it("a parada para conferir mostra tudo: o que veio antes dela vale como visto", () => {
    const unseen = createUnseenChanges(LOOK);
    unseen.pinMoved(A, 0);
    unseen.filled(10);
    unseen.shown();
    const seen = unseen.snapshot(B, 50);
    expect(seen.points).toEqual([B]);
    expect(unseen.changedSince(seen, B)).toBe(false);
    // O que muda depois da parada volta a contar
    unseen.filled(60);
    expect(unseen.changedSince(seen, B)).toBe(true);
  });
});

import { describe, expect, it, vi } from "vitest";
import { createPressHold, isHastyClick } from "./pressHold";

describe("createPressHold", () => {
  it("sem toque em andamento, a tarefa roda na hora", () => {
    const hold = createPressHold();
    const task = vi.fn();
    hold.run(task);
    expect(task).toHaveBeenCalledOnce();
  });

  it("durante o toque, espera o fim dele e roda na ordem em que chegou", () => {
    const hold = createPressHold();
    const order: string[] = [];
    hold.press();
    hold.run(() => order.push("começou a busca"));
    hold.run(() => order.push("resposta"));
    expect(order).toEqual([]);
    expect(hold.isPressing()).toBe(true);
    hold.release();
    expect(order).toEqual(["começou a busca", "resposta"]);
    expect(hold.isPressing()).toBe(false);
  });

  it("flush roda o que esperava sem encerrar o toque; o que chega depois volta a esperar", () => {
    const hold = createPressHold();
    const first = vi.fn();
    const second = vi.fn();
    hold.press();
    hold.run(first);
    hold.flush();
    expect(first).toHaveBeenCalledOnce();
    hold.run(second);
    expect(second).not.toHaveBeenCalled();
    hold.release();
    expect(second).toHaveBeenCalledOnce();
    expect(first).toHaveBeenCalledOnce();
  });

  it("reset descarta o que esperava (a gaveta fechou no meio do toque)", () => {
    const hold = createPressHold();
    const task = vi.fn();
    hold.press();
    hold.run(task);
    hold.reset();
    hold.release();
    expect(task).not.toHaveBeenCalled();
    expect(hold.isPressing()).toBe(false);
  });

  it("uma tarefa que agenda outra durante o flush não se perde nem roda duas vezes", () => {
    const hold = createPressHold();
    const inner = vi.fn();
    hold.press();
    hold.run(() => hold.run(inner));
    hold.release();
    expect(inner).toHaveBeenCalledOnce();
  });
  it("released: na hora sem toque; com toque, só depois do soltar e do que esperava por ele", async () => {
    const hold = createPressHold();
    const order: string[] = [];
    await hold.released();
    hold.press();
    hold.run(() => order.push("resposta"));
    const waiting = hold.released().then(() => order.push("Salvar continua"));
    await Promise.resolve();
    expect(order).toEqual([]);
    hold.release();
    await waiting;
    expect(order).toEqual(["resposta", "Salvar continua"]);
  });

  it("released também acaba quando a gaveta fecha no meio do toque (reset), sem rodar o que esperava", async () => {
    const hold = createPressHold();
    const task = vi.fn();
    hold.press();
    hold.run(task);
    const waiting = hold.released();
    hold.reset();
    await waiting;
    expect(task).not.toHaveBeenCalled();
  });
});

describe("isHastyClick", () => {
  const ARM = 500;

  it("o segundo clique de um duplo clique nunca é escolha, por mais tarde que chegue", () => {
    expect(isHastyClick(2, 5000, ARM)).toBe(true);
    expect(isHastyClick(3, 5000, ARM)).toBe(true);
  });

  it("clique ou toque logo depois de o botão aparecer não vale; depois do tempo de mirar, vale", () => {
    expect(isHastyClick(1, 0, ARM)).toBe(true);
    expect(isHastyClick(1, ARM - 1, ARM)).toBe(true);
    expect(isHastyClick(1, ARM, ARM)).toBe(false);
  });

  it("o teclado (detail 0) vale na hora, mesmo antes de o botão terminar de aparecer", () => {
    expect(isHastyClick(0, Number.NEGATIVE_INFINITY, ARM)).toBe(false);
    expect(isHastyClick(0, 0, ARM)).toBe(false);
  });
});

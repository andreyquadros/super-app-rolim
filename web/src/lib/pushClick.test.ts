import { describe, expect, it, vi } from "vitest";
import { handlePushClick, linkOnThisOrigin } from "./pushClick";

const OLD = "https://superapp-rolim.web.app";
const NEW = "https://superapp.rolimdemoura.ro.gov.br";

async function click(origin: string, link: string | undefined, openWindows: string[] = [], action = "") {
  const windows = openWindows.map((url) => ({ url, focus: vi.fn(async () => undefined) }));
  const openWindow = vi.fn(async () => undefined);
  const waits: Array<Promise<unknown>> = [];
  const event = {
    action,
    notification: { data: { FCM_MSG: { fcmOptions: { link } } }, close: vi.fn() },
    stopImmediatePropagation: vi.fn(),
    waitUntil: (done: Promise<unknown>) => void waits.push(done),
  };
  handlePushClick(event, { location: { origin }, clients: { matchAll: async () => windows, openWindow } });
  await Promise.all(waits);
  return { event, windows, openWindow };
}

describe("linkOnThisOrigin", () => {
  it("troca só o endereço: caminho, busca e âncora ficam", () => {
    expect(linkOnThisOrigin(`${OLD}/protocolos/zeladoria/abc?x=1#y`, NEW)).toBe(`${NEW}/protocolos/zeladoria/abc?x=1#y`);
  });

  it("mesmo endereço, sem link ou link inválido: fica com o SDK", () => {
    expect(linkOnThisOrigin(`${NEW}/comunicados`, NEW)).toBeNull();
    expect(linkOnThisOrigin(undefined, NEW)).toBeNull();
    expect(linkOnThisOrigin("https://", NEW)).toBeNull();
  });
});

describe("toque na notificação", () => {
  it.each([
    ["app instalado pelo endereço antigo, link do novo", OLD, NEW],
    ["app instalado pelo endereço novo, link do antigo", NEW, OLD],
  ])("%s: abre no endereço do aparelho", async (_name, installed, sent) => {
    const { event, openWindow } = await click(installed, `${sent}/comunicados`);
    expect(openWindow).toHaveBeenCalledExactlyOnceWith(`${installed}/comunicados`);
    expect(event.notification.close).toHaveBeenCalledOnce();
    expect(event.stopImmediatePropagation).toHaveBeenCalledOnce();
  });

  it("com o app aberto, traz a janela para a frente em vez de abrir outra", async () => {
    const { windows, openWindow } = await click(NEW, `${OLD}/comunicados`, ["https://outro.site/", `${NEW}/perfil`]);
    expect(windows[1].focus).toHaveBeenCalledOnce();
    expect(windows[0].focus).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("link do próprio endereço, sem mensagem do FCM ou botão da notificação: não mexe", async () => {
    for (const { event, openWindow } of [await click(NEW, `${NEW}/comunicados`), await click(NEW, undefined), await click(NEW, `${OLD}/x`, [], "abrir")]) {
      expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
      expect(openWindow).not.toHaveBeenCalled();
    }
  });
});

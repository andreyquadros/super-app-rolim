// Toque numa notificação cujo link é do outro endereço do app. O app abre em
// dois (superapp-rolim.web.app e superapp.rolimdemoura.ro.gov.br) e cada
// aparelho fica preso ao que instalou, com a sessão e os avisos dele. O SDK do
// FCM ignora o toque quando o link é de outro host: aqui o mesmo caminho abre
// no endereço deste aparelho.

/** Onde o SDK do FCM guarda a mensagem dentro da notificação */
const FCM_MESSAGE = "FCM_MSG";

interface AppWindow {
  url: string;
  focus: () => Promise<unknown>;
}

/** O que este módulo usa do service worker (os testes passam um de mentira) */
export interface PushClickWorker {
  location: { origin: string };
  clients: {
    matchAll: (options: { type: "window"; includeUncontrolled: boolean }) => Promise<ReadonlyArray<AppWindow>>;
    openWindow: (url: string) => Promise<unknown>;
  };
}

/** O que este módulo usa do evento notificationclick */
export interface PushClickEvent {
  action: string;
  notification: { data: unknown; close: () => void };
  stopImmediatePropagation: () => void;
  waitUntil: (done: Promise<unknown>) => void;
}

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** O caminho do link neste endereço; null quando o SDK dá conta (mesmo endereço, sem link ou link inválido). */
export function linkOnThisOrigin(link: unknown, origin: string): string | null {
  if (typeof link !== "string" || link === "") return null;
  try {
    const url = new URL(link, origin);
    if (url.origin === origin) return null;
    return `${origin}${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/** Como no SDK: traz a janela aberta do app para a frente ou, sem nenhuma, abre o link. */
async function focusOrOpen(worker: PushClickWorker, url: string): Promise<void> {
  const windows = await worker.clients.matchAll({ type: "window", includeUncontrolled: true });
  const open = windows.find((client) => new URL(client.url).origin === worker.location.origin);
  await (open ? open.focus() : worker.clients.openWindow(url));
}

/** Ouvinte de notificationclick: precisa ser registrado antes do SDK (getMessaging). */
export function handlePushClick(event: PushClickEvent, worker: PushClickWorker): void {
  const message = record(record(event.notification.data)[FCM_MESSAGE]);
  const url = linkOnThisOrigin(record(message.fcmOptions).link, worker.location.origin);
  if (!url || event.action) return;
  event.stopImmediatePropagation();
  event.notification.close();
  event.waitUntil(focusOrOpen(worker, url));
}

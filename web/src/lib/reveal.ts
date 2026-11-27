import { reducedMotion } from "./navMotion";

/** Tempo da rolagem suave (o navegador não avisa quando desiste dela) */
export const SMOOTH_SCROLL_MS = 600;
/** Folga entre o que aparece e a borda da área visível */
export const EDGE_GAP = 8;

/** Faixa vertical na tela (getBoundingClientRect) */
export interface Band {
  top: number;
  bottom: number;
}

/**
 * Quanto rolar (positivo = descer) para `target` entrar na faixa visível com
 * o mínimo de rolagem ("nearest"), sem tirar dela o campo em foco (`keep`):
 * quem digita no Bairro não pode ficar escrevendo às cegas atrás do título da
 * gaveta (WCAG 2.4.11). Sem espaço para os dois, o campo em foco ganha.
 */
export function scrollToShow(target: Band, visible: Band, keep: Band | null): number {
  const top = visible.top + EDGE_GAP;
  const bottom = visible.bottom - EDGE_GAP;
  // Acima: sobe até o começo. Abaixo: desce até o fim aparecer, sem passar o começo para cima da faixa
  const delta = target.top < top ? target.top - top : target.bottom > bottom ? Math.min(target.bottom - bottom, target.top - top) : 0;
  if (!keep) return delta;
  if (delta > 0) return Math.max(0, Math.min(delta, keep.top - top));
  if (delta < 0) return Math.min(0, Math.max(delta, keep.bottom - bottom));
  return 0;
}

/** Quem rola: o primeiro ancestral com rolagem própria (a gaveta), ou a página (null). */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = getComputedStyle(parent);
    if ((overflowY === "auto" || overflowY === "scroll") && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return null;
}

/** A parte visível de quem rola, abaixo do que fica grudado no topo (o título da gaveta). */
function visibleBand(scroller: HTMLElement | null): Band {
  if (!scroller) return { top: 0, bottom: window.innerHeight };
  const rect = scroller.getBoundingClientRect();
  const stuck = [...scroller.children]
    .filter((child) => getComputedStyle(child).position === "sticky")
    .map((child) => child.getBoundingClientRect())
    .filter((box) => box.top <= rect.top + 1)
    .map((box) => box.bottom);
  return { top: Math.max(rect.top, 0, ...stuck), bottom: Math.min(rect.bottom, window.innerHeight) };
}

/** Entradas que não são de digitar (a chave "Ativa", o tipo da unidade) */
const NOT_TYPED = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "file", "color", "image"]);

/** Campo de digitar: quem escreve nele não pode perdê-lo de vista. */
export function isTypingField(element: HTMLElement): boolean {
  if (element.isContentEditable || element.tagName === "TEXTAREA" || element.tagName === "SELECT") return true;
  return element.tagName === "INPUT" && !NOT_TYPED.has((element as HTMLInputElement).type);
}

/**
 * O campo de digitar em foco que precisa continuar à vista (fora do elemento
 * trazido e dentro de quem rola). A gaveta em foco (toque no vazio para fechar
 * o teclado), o "Fechar" do título ou um botão tocado no Safari não seguram a
 * rolagem: com eles, o mapa vinha para a tela só até a metade, ou nem vinha.
 */
function focusedOutside(element: HTMLElement, scroller: HTMLElement | null): HTMLElement | null {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || element.contains(focused) || !isTypingField(focused)) return null;
  return !scroller || scroller.contains(focused) ? focused : null;
}

const bandOf = (element: Element): Band => {
  const { top, bottom } = element.getBoundingClientRect();
  return { top, bottom };
};

/** O campo em foco com o rótulo dele ("Bairro" acima da caixa): os dois ficam à vista */
function fieldBand(field: HTMLElement): Band {
  // Campo de formulário (input, textarea, select) tem `labels`; o editável, não
  const labels = (field as Partial<HTMLInputElement>).labels;
  const bands = [field, ...(labels ? Array.from(labels) : [])].map(bandOf);
  return { top: Math.min(...bands.map((band) => band.top)), bottom: Math.max(...bands.map((band) => band.bottom)) };
}

/**
 * Traz o elemento à vista com o mínimo de rolagem, sem esconder o campo em
 * foco. Suave, ou na hora com "reduzir movimento". O Safari às vezes larga a
 * rolagem suave no meio (o foco mudando de campo ao mesmo tempo): depois do
 * tempo dela, o que faltar é rolado na hora.
 */
export function reveal(element: HTMLElement | null): void {
  if (!element) return;
  const scroller = scrollerOf(element);
  const move = (behavior: ScrollBehavior) => {
    const keep = focusedOutside(element, scroller);
    const delta = scrollToShow(bandOf(element), visibleBand(scroller), keep ? fieldBand(keep) : null);
    if (Math.abs(delta) >= 1) (scroller ?? window).scrollBy({ top: delta, behavior });
  };
  if (reducedMotion()) {
    move("auto");
    return;
  }
  move("smooth");
  const watch = watchUserScroll();
  window.setTimeout(() => {
    const touched = watch.stop();
    // A pessoa rolou ou tocou nesse meio-tempo: a tela é dela, nada de puxar de volta
    if (!touched && element.isConnected) move("auto");
  }, SMOOTH_SCROLL_MS);
}

/**
 * A pessoa rolando: roda do mouse ou dedo arrastando. Toque parado e tecla não
 * contam: tocar ou digitar no próximo campo é justamente quando o Safari larga
 * a rolagem suave no meio, e aí a rolagem na hora ainda é necessária.
 */
const USER_SCROLL_EVENTS = ["wheel", "touchmove"] as const;

/** Ouve a pessoa mexendo na tela; `stop` para de ouvir e diz se ela mexeu. */
function watchUserScroll(): { stop: () => boolean } {
  const controller = new AbortController();
  let touched = false;
  const onUser = () => {
    touched = true;
  };
  USER_SCROLL_EVENTS.forEach((type) => window.addEventListener(type, onUser, { capture: true, passive: true, signal: controller.signal }));
  return {
    stop: () => {
      controller.abort();
      return touched;
    },
  };
}

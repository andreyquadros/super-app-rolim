import { useEffect, type RefObject } from "react";
import type { PressHold } from "@/lib/pressHold";

/**
 * Sem clique depois de soltar (arraste do marcador, toque longo): o que
 * esperava acontece depois disso. No celular o clique vem depois do fim do
 * toque, junto do foco saindo do campo: soltar não basta, é preciso esperar o
 * clique.
 */
export const RELEASE_WITHOUT_CLICK_MS = 600;

/**
 * Dentro de `root` ou na lista de opções que um campo dele abriu (Tipo, Bairro,
 * Responsáveis): o Mantine põe a lista num portal no fim da página, fora do
 * formulário, e a resposta que chegava com o dedo numa opção rolava a gaveta
 * debaixo dele (escolhia "Linha" no lugar de "Avenida").
 */
function isInside(root: HTMLElement, target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (root.contains(target)) return true;
  const list = target.closest('[role="listbox"]');
  return list !== null && list.id !== "" && root.querySelector(`[aria-controls="${CSS.escape(list.id)}"]`) !== null;
}

/**
 * Liga o `hold` aos toques e cliques dentro de `root`: do pointerdown até o
 * clique ter feito o seu trabalho (ou, sem clique, até pouco depois de soltar).
 * Tudo é ouvido na janela, na captura: antes do React, cujos handlers de captura
 * (o mapa põe o foco em si no onPointerDownCapture) rodam antes de qualquer
 * ouvinte nativo posto num elemento dentro do app, como o formulário.
 */
export function usePressHold(root: RefObject<HTMLElement | null>, hold: PressHold): void {
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const releaseAfter = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(hold.release, ms);
    };
    // Só o botão principal (dedo, caneta ou o esquerdo do mouse): o direito abre o menu e não clica
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || !isInside(element, event.target)) return;
      clearTimeout(timer);
      hold.press();
    };
    // Ouvido na captura, antes do botão: o que esperava acontece logo depois do clique fazer o trabalho dele
    const onClick = () => {
      if (hold.isPressing()) releaseAfter(0);
    };
    const onUp = () => {
      if (hold.isPressing()) releaseAfter(RELEASE_WITHOUT_CLICK_MS);
    };
    // O navegador tomou o toque para rolar a tela, ou a janela perdeu o foco no meio
    // do toque (outra aba, outro programa): não vem clique nem, às vezes, o soltar
    const onCancel = () => {
      if (hold.isPressing()) releaseAfter(0);
    };
    // Mouse andando sem botão apertado: o soltar se perdeu (o Safari não manda
    // pointerup nem pointercancel depois de arrastar um link ou um texto)
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.buttons === 0) onCancel();
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("dragend", onCancel, true);
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("blur", onCancel);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("dragend", onCancel, true);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("blur", onCancel);
      clearTimeout(timer);
      // A gaveta fechou no meio de um toque: a resposta que esperava não chega mais
      hold.reset();
    };
  }, [root, hold]);
}

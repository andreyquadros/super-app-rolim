import { useEffect, useRef, useState } from "react";
import type { LatLng } from "@/domain/geo";
import { useGeolocation, type GeolocationFix } from "@/hooks/useGeolocation";
import type { PressHold } from "@/lib/pressHold";
import type { AddressLocator } from "./useAddressLocator";

/** Ela marcou o ponto enquanto o aparelho procurava: vale o dela */
export const HAND_WON = "Você marcou o ponto no mapa enquanto procurávamos: a localização do aparelho não foi usada.";

/**
 * O valor como a tela o mostra: com o dedo no Salvar ou no mapa, a troca
 * espera o fim do toque. O aviso do aparelho (permissão, demora) entra acima
 * do mapa e o empurrava debaixo do dedo.
 */
function useHeld<T>(value: T, hold: Pick<PressHold, "run">): T {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    hold.run(() => setShown(value));
  }, [value, hold]);
  return shown;
}

/**
 * "Usar minha localização". O botão não fica desabilitado enquanto procura
 * (o foco ficaria perdido na página): repetir o toque não faz nada. O aviso
 * some quando o marcador muda por outro caminho (toque, busca, oferta).
 * `onFix` devolve o aviso quando o ponto não serve. A localização que chega
 * com o dedo no Salvar ou no mapa espera o fim do toque (`locator.hold`), como
 * a resposta da busca: o mapa e a gaveta não andam debaixo dele.
 */
export function useMyLocation(point: LatLng | null, onFix: (fix: GeolocationFix) => string | null, locator: Pick<AddressLocator, "hold" | "handPlacements">) {
  const geo = useGeolocation();
  const [note, setNote] = useState<string | null>(null);
  const [notePoint, setNotePoint] = useState(point);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const alert = geo.error ?? note;
  if (notePoint !== point) {
    setNotePoint(point);
    if (alert) {
      setNote(null);
      geo.clearError();
    }
  }
  const shownAlert = useHeld(alert, locator.hold);

  const locate = async () => {
    if (busy.current) return;
    busy.current = true;
    setNote(null);
    const asked = locator.handPlacements();
    try {
      const fix = await geo.locateFix();
      if (!fix) return;
      locator.hold.run(() => {
        // A gaveta fechou enquanto o aparelho procurava: nada de marcar nem de pedir o endereço
        if (!alive.current) return;
        setNote(locator.handPlacements() === asked ? onFix(fix) : HAND_WON);
      });
    } finally {
      busy.current = false;
    }
  };

  return { locating: geo.loading, alert: shownAlert, locate };
}

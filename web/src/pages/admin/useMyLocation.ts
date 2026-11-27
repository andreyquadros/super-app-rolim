import { useEffect, useRef, useState } from "react";
import type { LatLng } from "@/domain/geo";
import { useGeolocation, type GeolocationFix } from "@/hooks/useGeolocation";

/**
 * "Usar minha localização". O botão não fica desabilitado enquanto procura
 * (o foco ficaria perdido na página): repetir o toque não faz nada. O aviso
 * some quando o marcador muda por outro caminho (toque, busca, oferta).
 * `onFix` devolve o aviso quando o ponto não serve.
 */
export function useMyLocation(point: LatLng | null, onFix: (fix: GeolocationFix) => string | null) {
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

  const locate = async () => {
    if (busy.current) return;
    busy.current = true;
    setNote(null);
    try {
      const fix = await geo.locateFix();
      // A gaveta fechou enquanto o aparelho procurava: nada de marcar nem de pedir o endereço
      if (fix && alive.current) setNote(onFix(fix));
    } finally {
      busy.current = false;
    }
  };

  return { locating: geo.loading, alert, locate };
}

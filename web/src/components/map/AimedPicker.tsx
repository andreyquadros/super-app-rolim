import { useCallback, useId, useState, type FocusEvent, type PointerEvent } from "react";
import { CITY_CENTER } from "@/config/city";
import type { LatLng } from "@/domain/geo";
import classes from "./AimedPicker.module.css";
import { MapPicker } from "./index";
import type { MapPickerProps } from "./LeafletMaps";

// ~10 cm: o ponto marcado está no centro do mapa (a mira some atrás do marcador)
const SAME_POINT = 1e-6;

function samePoint(a: LatLng | null, b: LatLng): boolean {
  return a !== null && Math.abs(a.lat - b.lat) < SAME_POINT && Math.abs(a.lng - b.lng) < SAME_POINT;
}

export interface AimedPickerProps extends MapPickerProps {
  /** "always": mira sempre à vista (cidadão); "keyboard": só com o mapa em foco pelo teclado (painel) */
  aim: "always" | "keyboard";
  /** Classe do quadro em volta do mapa (borda, cantos) */
  className?: string;
  /** Dica visível com o mapa em foco pelo teclado */
  keysHint?: string;
}

const DEFAULT_HINT = "Use as setas para mover o mapa e Enter para marcar o centro.";

/**
 * Mapa de marcar o ponto com a mira no centro e a dica do teclado: as setas
 * movem o mapa até a mira e Enter marca o centro. Sem `describedBy`, a dica
 * também é a descrição do mapa para o leitor de tela.
 */
export function AimedPicker({ aim, className, keysHint = DEFAULT_HINT, describedBy, onCenterChange, ...picker }: AimedPickerProps) {
  const [center, setCenter] = useState<LatLng>(picker.value ?? CITY_CENTER);
  const hintId = useId();
  const report = useCallback(
    (next: LatLng) => {
      setCenter(next);
      onCenterChange?.(next);
    },
    [onCenterChange],
  );
  // Toque ou clique no mapa: sem mira nem dica (o Leaflet põe o foco no mapa e o
  // navegador o marca como foco de teclado se a pessoa vinha digitando num campo)
  const [pointer, setPointer] = useState(false);
  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setPointer(false);
  };
  // O Leaflet põe o foco no mapa ao apertar sem preventScroll e só desfaz a rolagem da
  // página: dentro da gaveta, o mapa meio fora da tela subia entre apertar e soltar, e o
  // toque marcava um ponto 20 a 60 px abaixo do dedo. Com o foco já no mapa, ele não mexe.
  const press = (event: PointerEvent<HTMLDivElement>) => {
    setPointer(true);
    event.currentTarget.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true });
  };
  const frame = className ? `${classes.frame} ${className}` : classes.frame;

  return (
    <div
      className={frame}
      data-aim={aim}
      data-centered={samePoint(picker.value, center) || undefined}
      data-pointer={pointer || undefined}
      // Captura: o Leaflet interrompe a propagação das teclas e do toque no mapa
      onPointerDownCapture={press}
      onKeyDownCapture={() => setPointer(false)}
      onBlur={leave}
    >
      <MapPicker {...picker} describedBy={describedBy ?? hintId} onCenterChange={report} />
      <span className={classes.crosshair} aria-hidden />
      {/* Lido como descrição do mapa (aria-describedby), não como parágrafo solto */}
      <p id={hintId} className={classes.keysHint} aria-hidden>
        {keysHint}
      </p>
    </div>
  );
}

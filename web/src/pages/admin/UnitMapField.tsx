import { Button, Loader, Text } from "@mantine/core";
import { IconAlertTriangle, IconCurrentLocation, IconMapPinExclamation } from "@tabler/icons-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { AimedPicker } from "@/components/map/AimedPicker";
import type { LatLng } from "@/domain/geo";
import type { GeolocationFix } from "@/hooks/useGeolocation";
import { reveal } from "@/lib/reveal";
import classes from "./BuildingAddress.module.css";
import { MapOffer, MapStatus, OFFER_ARM_MS } from "./MapStatus";
import type { PinSource } from "./addressLocator";
import type { AddressLocator } from "./useAddressLocator";
import { useMyLocation } from "./useMyLocation";

const MAP_HEIGHT = 260;

interface MyLocationProps {
  labelId: string;
  gps: ReturnType<typeof useMyLocation>;
}

/** Título do mapa com o botão "Usar minha localização", a dica e o aviso do GPS. */
function MyLocation({ labelId, gps }: MyLocationProps) {
  const helpId = useId();
  return (
    <>
      <div className={classes.mapHeader}>
        <p id={labelId} className={classes.groupTitle}>
          Localização no mapa
        </p>
        <Button
          variant="light"
          className={classes.gps}
          leftSection={gps.locating ? <Loader size={18} color="var(--button-color)" aria-hidden /> : <IconCurrentLocation size={18} aria-hidden />}
          onClick={() => void gps.locate()}
          aria-describedby={helpId}
          aria-busy={gps.locating || undefined}
        >
          {gps.locating ? "Procurando sua localização…" : "Usar minha localização"}
        </Button>
      </div>
      <Text id={helpId} size="xs" c="dimmed" className={classes.help}>
        Para quando você estiver na unidade: o marcador vai para onde você está.
      </Text>
      {gps.alert && (
        <p className={classes.alert} role="alert">
          <IconAlertTriangle size={18} aria-hidden />
          {gps.alert}
        </p>
      )}
    </>
  );
}

interface UnitMapFieldProps {
  point: LatLng | null;
  locator: AddressLocator;
  /** Toque, arraste ou Enter no mapa */
  onPick: (point: LatLng) => void;
  /** Ponto do GPS; devolve o aviso quando ele não serve (fora da cidade, impreciso demais) */
  onGpsFix: (fix: GeolocationFix) => string | null;
  /** Erro do ponto (depois de tentar salvar, ou ponto fora do município) */
  error?: ReactNode;
}

/** Quem leva o marcador sem a pessoa tocar no mapa: aí o mapa entra na tela */
const MOVED_FOR_YOU: ReadonlySet<PinSource> = new Set<PinSource>(["search", "gps"]);

/**
 * A busca ou o GPS levou o marcador: o mapa entra na tela, para o marcador não
 * ficar cortado na borda de baixo (no celular, o GPS o punha fora da tela).
 * Só quando o ponto muda de verdade (a mesma rua achada de novo não rola), e
 * sem esconder o campo em que a pessoa está digitando (lib/reveal.ts).
 */
export function useShowMovedPin(map: { current: HTMLElement | null }, point: LatLng | null, source: PinSource) {
  const moved = MOVED_FOR_YOU.has(source) && point ? `${point.lat.toFixed(6)},${point.lng.toFixed(6)}` : null;
  // O ponto com que o mapa montou já estava lá (a pessoa voltou ao passo do mapa): não rola até ele
  const shown = useRef(moved);
  useEffect(() => {
    if (moved && moved !== shown.current) reveal(map.current);
    shown.current = moved;
  }, [map, moved]);
}

/**
 * O segundo clique de um duplo clique no "Levar o marcador…" cai no mapa (o
 * botão some no primeiro): não marca ali, a uns 100 m do endereço escolhido.
 */
export function useTakenOffer(onPick: (point: LatLng) => void, onTaken: () => void) {
  const takenAt = useRef(Number.NEGATIVE_INFINITY);
  return {
    pick: (point: LatLng) => {
      if (performance.now() - takenAt.current >= OFFER_ARM_MS) onPick(point);
    },
    taken: () => {
      takenAt.current = performance.now();
      onTaken();
    },
  };
}

/**
 * Mapa da unidade: o marcador segue o endereço digitado, o GPS ou o toque.
 * A linha do mapa conta o que aconteceu (sem vermelho) e fica acima dele,
 * perto dos campos; o erro em vermelho só aparece ao salvar.
 */
export function UnitMapField({ point, locator, onPick, onGpsFix, error }: UnitMapFieldProps) {
  const labelId = useId();
  const keysId = useId();
  const errorId = useId();
  const mapRef = useRef<HTMLDivElement>(null);
  const gps = useMyLocation(point, onGpsFix, locator);
  useShowMovedPin(mapRef, point, locator.state.source);
  // O botão some depois do toque: o foco vai para o mapa, onde o marcador chegou
  const offer = useTakenOffer(onPick, () => mapRef.current?.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true }));

  return (
    // data-map-field: o Salvar traz este bloco à vista quando o marcador chega durante a espera
    <div role="group" aria-labelledby={labelId} className={classes.mapGroup} data-map-field>
      <MyLocation labelId={labelId} gps={gps} />
      <MapStatus locator={locator} />
      <div
        ref={mapRef}
        className={classes.map}
        data-testid="mapa-da-unidade"
        data-source={locator.state.source}
        data-lat={point?.lat.toFixed(6)}
        data-lng={point?.lng.toFixed(6)}
        // O Salvar com o ponto faltando leva o foco ao mapa
        data-invalid={error ? "" : undefined}
      >
        {/* Antes do mapa na ordem do Tab, como a frase que ela completa */}
        <MapOffer locator={locator} onOfferTaken={offer.taken} />
        {/* Mira e dica só com o teclado no mapa (Enter marca o centro); o toque marca onde tocou */}
        <AimedPicker
          aim="keyboard"
          value={point}
          onChange={offer.pick}
          height={MAP_HEIGHT}
          label="Mapa da localização da unidade"
          describedBy={error ? `${errorId} ${keysId}` : keysId}
        />
        <span id={keysId} hidden>
          Toque no mapa ou arraste o marcador até a porta da unidade. No teclado, use as setas para mover o mapa e Enter para marcar o centro.
        </span>
      </div>
      {error && (
        <p id={errorId} className={classes.pointError} role="alert">
          <IconMapPinExclamation size={18} aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}

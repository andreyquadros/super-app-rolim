// Carregado sob demanda (Leaflet ~150 KB): importe via components/map/index.tsx
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import { CircleMarker, MapContainer, Marker, Polygon, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { CITY_BOUNDARY, CITY_CENTER, CITY_ZOOM, MAP_TILES } from "@/config/city";
import { isInsideMunicipality, type LatLng } from "@/domain/geo";
import { reducedMotion } from "@/lib/navMotion";

const PIN = L.divIcon({ className: "", html: '<div class="map-pin"></div>', iconSize: [34, 34], iconAnchor: [17, 41] });
const BOUNDARY = CITY_BOUNDARY.map(([lng, lat]) => [lat, lng] as [number, number]);
const PICK_KEYS = new Set(["Enter", " "]);

function Boundary() {
  return (
    <Polygon
      positions={BOUNDARY}
      pathOptions={{ color: "#0d7a49", weight: 2, dashArray: "6 6", fillOpacity: 0.03, interactive: false }}
    />
  );
}

/**
 * Os créditos do mapa (OpenStreetMap, Leaflet) abrem em outra aba: um toque
 * duplo que cai neles não leva embora o formulário que estava sendo preenchido.
 */
function CreditsInNewTab() {
  const map = useMap();
  useEffect(() => {
    const credits = map.attributionControl?.getContainer();
    if (!credits) return;
    // Na hora do clique: o Leaflet reescreve os créditos quando uma camada entra
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      if (!link) return;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    };
    credits.addEventListener("click", onClick, true);
    return () => credits.removeEventListener("click", onClick, true);
  }, [map]);
  return null;
}

/** Zoom com nomes em português ("Aproximar", "Afastar"), sem a dica flutuante do title. */
function Zoom() {
  const map = useMap();
  useEffect(() => {
    const control = L.control.zoom({ position: "topleft", zoomInTitle: "Aproximar", zoomOutTitle: "Afastar" }).addTo(map);
    // O nome acessível continua no aria-label que o Leaflet põe em cada botão
    control.getContainer()?.querySelectorAll("a").forEach((link) => link.removeAttribute("title"));
    return () => {
      control.remove();
    };
  }, [map]);
  return null;
}

/** Campos internos do Leaflet 1.9 com timers que sobrevivem ao map.remove() */
interface PendingZoom {
  _animatingZoom?: boolean;
  scrollWheelZoom?: { _timer?: ReturnType<typeof setTimeout> };
}

/**
 * O Leaflet termina o zoom num timer que usa o mapa já removido ("_leaflet_pos"):
 * a gaveta fechada logo depois do zoom quebrava. São dois: o fim da animação
 * (250 ms; botões +/−, dois toques, teclado) e a roda do mouse, que junta os
 * giros por 40 ms antes de aproximar. Ao sair da tela, nenhum dos dois roda.
 */
function PendingZoomGuard() {
  const map = useMap();
  useEffect(
    () => () => {
      const pending = map as unknown as PendingZoom;
      // Com _animatingZoom em false, _onZoomTransitionEnd não faz nada
      pending._animatingZoom = false;
      clearTimeout(pending.scrollWheelZoom?._timer);
    },
    [map],
  );
  return null;
}

function Recenter({ point, zoom }: { point: LatLng | null; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (!point) return;
    // Ponto fora do município: sem zoom, para a linha tracejada continuar à vista
    if (!isInsideMunicipality(point)) {
      if (!map.getBounds().contains([point.lat, point.lng])) map.panTo([point.lat, point.lng], { animate: false });
      return;
    }
    const target = zoom ?? Math.max(map.getZoom(), 16);
    // Só o deslocamento é animado. A animação de zoom termina num timer de 250 ms
    // que quebra ("_leaflet_pos") se o mapa sair da tela antes (gaveta fechada).
    // O Leaflet anima por JavaScript: o CSS de "reduzir movimento" não o alcança.
    map.setView([point.lat, point.lng], target, { animate: target === map.getZoom() && !reducedMotion() });
  }, [map, point, zoom]);
  return null;
}

function ClickToPick({ onPick }: { onPick: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

interface MapNameProps {
  label: string;
  /** "application" no mapa de marcar (as setas vão para o mapa); "region" no de ver */
  role: "application" | "region";
  describedBy?: string;
}

/** Nome do quadro do mapa, que recebe o foco do teclado (o Leaflet o deixa sem nome). */
function MapName({ label, role, describedBy }: MapNameProps) {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    container.setAttribute("role", role);
    container.setAttribute("aria-label", label);
    if (describedBy) container.setAttribute("aria-describedby", describedBy);
    return () => container.removeAttribute("aria-describedby");
  }, [map, label, role, describedBy]);
  return null;
}

/** Até essa distância (em pixels da tela) do centro, o marcador já está onde Enter o poria */
const CENTERED_PX = 3;

/**
 * O ponto sob a mira (o meio do quadro). O map.getCenter() do Leaflet 1.9 devolve
 * o centro guardado quando o painel do mapa volta ao deslocamento (0, 0), e depois
 * de um zoom com o mapa deslocado esse centro é velho: Enter marcava o ponto de antes.
 */
function aimedPoint(map: L.Map): LatLng {
  const size = map.getSize();
  // Quadro ainda sem tamanho (fora da tela): aí só o centro guardado serve
  const center = size.x > 0 && size.y > 0 ? map.containerPointToLatLng(size.divideBy(2)) : map.getCenter();
  return { lat: center.lat, lng: center.lng };
}

/**
 * Teclado: as setas movem o mapa (Leaflet) e Enter ou Espaço marcam o centro,
 * onde fica a mira desenhada por quem usa o mapa. Com o marcador já no centro,
 * Enter não faz nada: quem chegou ao mapa pelo Salvar e aperta Enter de novo
 * não troca o aviso do mapa ("confira o nome da rua") por "colocado por você".
 */
function KeyboardPick({ value, onPick }: { value: LatLng | null; onPick: (p: LatLng) => void }) {
  const map = useMap();
  // Os valores mais recentes, sem religar o listener a cada renderização
  const latest = useRef({ value, onPick });
  useEffect(() => {
    latest.current = { value, onPick };
  }, [value, onPick]);

  useEffect(() => {
    const container = map.getContainer();
    const onKeyDown = (event: KeyboardEvent) => {
      // Só no mapa em si (não nos botões de zoom ou nos links dos créditos)
      if (event.target !== container || !PICK_KEYS.has(event.key)) return;
      event.preventDefault();
      const { value: pin, onPick: pick } = latest.current;
      if (pin && map.latLngToContainerPoint([pin.lat, pin.lng]).distanceTo(map.getSize().divideBy(2)) <= CENTERED_PX) return;
      pick(aimedPoint(map));
    };
    container.addEventListener("keydown", onKeyDown);
    return () => container.removeEventListener("keydown", onKeyDown);
  }, [map]);
  return null;
}

/** Informa o centro atual (para o botão "Marcar o centro do mapa" fora do mapa). */
function CenterReport({ onCenterChange }: { onCenterChange: (center: LatLng) => void }) {
  const map = useMapEvents({ moveend: () => onCenterChange(aimedPoint(map)) });
  useEffect(() => {
    onCenterChange(aimedPoint(map));
  }, [map, onCenterChange]);
  return null;
}

export interface MapPickerProps {
  value: LatLng | null;
  onChange: (point: LatLng) => void;
  height?: number;
  /** Nome do mapa para leitores de tela */
  label?: string;
  /** id do texto com as instruções de teclado */
  describedBy?: string;
  onCenterChange?: (center: LatLng) => void;
}

export function MapPicker({ value, onChange, height = 320, label = "Mapa para marcar o local", describedBy, onCenterChange }: MapPickerProps) {
  const handlers = useMemo(
    () => ({
      dragend: (e: L.DragEndEvent) => {
        const p = (e.target as L.Marker).getLatLng();
        onChange({ lat: p.lat, lng: p.lng });
      },
    }),
    [onChange],
  );

  return (
    <MapContainer center={value ?? CITY_CENTER} zoom={value ? 16 : CITY_ZOOM} style={{ height }} scrollWheelZoom zoomControl={false}>
      <TileLayer url={MAP_TILES.url} attribution={MAP_TILES.attribution} maxZoom={19} crossOrigin />
      <CreditsInNewTab />
      <Zoom />
      <PendingZoomGuard />
      <Boundary />
      <ClickToPick onPick={onChange} />
      <MapName label={label} role="application" describedBy={describedBy} />
      <KeyboardPick value={value} onPick={onChange} />
      {onCenterChange && <CenterReport onCenterChange={onCenterChange} />}
      <Recenter point={value} />
      {/* Arrastar é só com o dedo ou o mouse; no teclado, Enter marca o centro */}
      {value && <Marker position={value} icon={PIN} draggable keyboard={false} eventHandlers={handlers} />}
    </MapContainer>
  );
}

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  color: string;
  label: string;
  onClick?: () => void;
}

export interface MapViewProps {
  markers: MapMarker[];
  /** Nome do mapa para leitores de tela */
  label?: string;
  height?: number;
  center?: LatLng;
  zoom?: number;
  showBoundary?: boolean;
}

/**
 * Pontos sem ação são só desenho (sem foco e sem dica flutuante): a lista ao
 * lado do mapa já traz os nomes. Pontos com ação ganham o nome no aria-label.
 */
function Point({ marker, large }: { marker: MapMarker; large: boolean }) {
  const { onClick, label } = marker;
  const handlers = useMemo<L.LeafletEventHandlerFnMap | undefined>(
    () =>
      onClick
        ? {
            click: onClick,
            add: (e) => (e.target as L.Path).getElement()?.setAttribute("aria-label", label),
          }
        : undefined,
    [onClick, label],
  );
  return (
    <CircleMarker
      center={[marker.lat, marker.lng]}
      radius={large ? 11 : 8}
      pathOptions={{ color: "#ffffff", weight: 2, fillColor: marker.color, fillOpacity: 0.95, interactive: Boolean(onClick) }}
      eventHandlers={handlers}
    />
  );
}

export function MapView({ markers, label = "Mapa", height = 300, center, zoom, showBoundary = false }: MapViewProps) {
  const single = markers.length === 1 ? markers[0] : null;
  const initial = center ?? (single ? { lat: single.lat, lng: single.lng } : CITY_CENTER);
  return (
    <MapContainer center={initial} zoom={zoom ?? (single ? 16 : CITY_ZOOM)} style={{ height }} scrollWheelZoom={false} zoomControl={false}>
      <TileLayer url={MAP_TILES.url} attribution={MAP_TILES.attribution} maxZoom={19} crossOrigin />
      <CreditsInNewTab />
      <Zoom />
      <PendingZoomGuard />
      <MapName label={label} role="region" />
      {showBoundary && <Boundary />}
      {markers.map((m) => (
        <Point key={m.id} marker={m} large={single !== null} />
      ))}
    </MapContainer>
  );
}

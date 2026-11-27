// As frases da linha do mapa e dos avisos do GPS no cadastro de unidade.
// Ficam fora de addressLocator.ts (as regras de quem move o marcador).
import { CITY_NAME } from "@/config/city";
import { isInsideMunicipality, type LatLng } from "@/domain/geo";
import { GPS_ACCURACY_WARN_METERS, GPS_UNUSABLE_METERS, type LocatorStatus, type PinAfterMiss, type PinSource, type SettledStatus } from "./addressLocator";

/** "250 m", "1,5 km", "25 km" */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  const km = meters / 1000;
  return `${km.toLocaleString("pt-BR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
}

/** Ponto do GPS que não serve para a unidade: a frase do aviso (ou null se serve). */
export function gpsProblem(point: LatLng, accuracy: number | null): string | null {
  const advice = "Digite o endereço ou toque no mapa.";
  if (accuracy !== null && accuracy > GPS_UNUSABLE_METERS) {
    return `Sua localização veio imprecisa demais (cerca de ${formatDistance(accuracy)}): o aparelho pode estar sem GPS. ${advice}`;
  }
  if (!isInsideMunicipality(point)) return `Sua localização ficou fora de ${CITY_NAME}: o aparelho pode estar sem GPS. ${advice}`;
  return null;
}

const KEPT_WHERE: Record<PinSource, string> = {
  none: "onde estava",
  search: "onde estava",
  manual: "onde você colocou",
  gps: "na sua localização",
  saved: "na posição salva",
};

const MISS_PIN: Record<PinAfterMiss, string> = {
  none: "Toque no mapa para marcar o local.",
  kept: "O marcador continua onde está.",
  cleared: "O marcador do endereço anterior saiu do mapa. Toque no mapa para marcar o local.",
};

/** O Salvar viu o marcador chegar: a pessoa confere antes de gravar */
const CONFIRM_SAVE = "Confira o marcador e toque em Salvar de novo.";

type GpsStatus = Extract<SettledStatus, { kind: "gps" }>;

function gpsText({ accuracy, filled }: GpsStatus): string {
  const notes = [
    "Marcador na sua localização atual.",
    accuracy !== null && accuracy > GPS_ACCURACY_WARN_METERS ? `Precisão de cerca de ${formatDistance(accuracy)}: confira o marcador.` : "",
    // O número do mapa perto do GPS costuma errar: a pessoa confere antes de salvar
    filled ? "Endereço preenchido pelo mapa: confira a rua e o número." : "",
  ];
  return notes.filter(Boolean).join(" ");
}

function foundText({ precision, street, similar }: Extract<SettledStatus, { kind: "found" }>): string {
  // Nome parecido: o marcador foi, mas a pessoa confere se é mesmo essa rua
  if (similar) return `No mapa, o nome mais parecido é “${street}”: confira o nome da rua. Marcador aproximado: arraste até a porta da unidade.`;
  return precision === "address"
    ? "Marcador no endereço encontrado. Confira e arraste se precisar."
    : `Marcador no meio da ${street}: posição aproximada. Arraste até a porta da unidade.`;
}

/** A linha do mapa (lida pelo leitor de tela a cada mudança). */
export function statusText(status: LocatorStatus): string {
  const text = baseText(status);
  return status.kind !== "searching" && status.confirm ? `${text} ${CONFIRM_SAVE}` : text;
}

function baseText(status: LocatorStatus): string {
  switch (status.kind) {
    case "empty":
      return "Digite o endereço ou toque no mapa para marcar a porta da unidade.";
    case "saved":
      return "Marcador na posição salva da unidade. Arraste ou toque no mapa para mudar.";
    case "searching":
      return "Procurando o endereço no mapa…";
    case "found":
      return foundText(status);
    case "kept":
      return status.similarTo
        ? `No mapa, o nome mais parecido é “${status.similarTo}”, mas o marcador continua ${KEPT_WHERE[status.source]}.`
        : `Achamos o endereço no mapa, mas o marcador continua ${KEPT_WHERE[status.source]}.`;
    case "matches":
      return "O marcador já está perto desse endereço.";
    case "not-found":
      return `Não achamos esse endereço no mapa. ${MISS_PIN[status.pin]}`;
    case "failed":
      return `Não foi possível buscar o endereço agora. ${MISS_PIN[status.pin]}`;
    case "manual":
      return "Marcador colocado por você.";
    case "outside":
      return `Este ponto fica fora de ${CITY_NAME}: toque dentro da linha tracejada.`;
    case "gps":
      return gpsText(status);
  }
}

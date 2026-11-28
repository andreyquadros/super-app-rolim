// As frases da linha do mapa e dos avisos do GPS (cadastro de unidade e
// problema na rua). Ficam fora de addressLocator.ts (as regras de quem move o
// marcador).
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

/** O que muda entre o cadastro de unidade e o pedido do cidadão */
export interface MapWording {
  /** Sem marcador nem endereço */
  empty: string;
  /** O marcador está no meio da rua ou num nome parecido: o que fazer */
  adjust: string;
  /** O botão que espera a busca e para se o marcador chegou ("Salvar", "Continuar") */
  confirm: string;
  /** Depois de "o marcador continua…": o que fazer com a oferta de levá-lo (vazio no painel) */
  keptHint: string;
}

export const UNIT_WORDING: MapWording = {
  empty: "Digite o endereço ou toque no mapa para marcar a porta da unidade.",
  adjust: "Arraste até a porta da unidade.",
  confirm: "Salvar",
  keptHint: "",
};

/** Quem registra o problema pode não estar no lugar: o endereço digitado basta para marcar */
export const ISSUE_WORDING: MapWording = {
  empty: "Use sua localização, digite a rua abaixo ou toque no mapa para marcar o local.",
  adjust: "Se souber, arraste até o ponto exato.",
  confirm: "Continuar",
  keptHint: "Se o problema é nessa rua, toque em “Levar o marcador para este endereço”. Se é onde o marcador está, toque em Continuar.",
};

/** O botão viu o marcador chegar: a pessoa confere antes de seguir */
const confirmText = (wording: MapWording) => `Confira o marcador e toque em ${wording.confirm} de novo.`;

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

function foundText({ precision, street, similar }: Extract<SettledStatus, { kind: "found" }>, wording: MapWording): string {
  // Nome parecido: o marcador foi, mas a pessoa confere se é mesmo essa rua
  const adjust = wording.adjust.charAt(0).toLowerCase() + wording.adjust.slice(1);
  if (similar) return `No mapa, o nome mais parecido é “${street}”: confira o nome da rua. Marcador aproximado: ${adjust}`;
  return precision === "address"
    ? "Marcador no endereço encontrado. Confira e arraste se precisar."
    : `Marcador no meio da ${street}: posição aproximada. ${wording.adjust}`;
}

/** A linha do mapa (lida pelo leitor de tela a cada mudança). */
export function statusText(status: LocatorStatus, wording: MapWording = UNIT_WORDING): string {
  const text = baseText(status, wording);
  return status.kind !== "searching" && status.confirm ? `${text} ${confirmText(wording)}` : text;
}

function baseText(status: LocatorStatus, wording: MapWording): string {
  switch (status.kind) {
    case "empty":
      return wording.empty;
    case "saved":
      return "Marcador na posição salva da unidade. Arraste ou toque no mapa para mudar.";
    case "searching":
      return "Procurando o endereço no mapa…";
    case "found":
      return foundText(status, wording);
    case "kept": {
      const kept = status.similarTo
        ? `No mapa, o nome mais parecido é “${status.similarTo}”, mas o marcador continua ${KEPT_WHERE[status.source]}.`
        : `Achamos o endereço no mapa, mas o marcador continua ${KEPT_WHERE[status.source]}.`;
      return wording.keptHint ? `${kept} ${wording.keptHint}` : kept;
    }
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

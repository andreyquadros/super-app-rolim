import { Select } from "@mantine/core";
import { IconAlertTriangle, IconRefresh, IconWifiOff } from "@tabler/icons-react";
import { unitOptions } from "@/domain/units";
import type { PublicUnits } from "@/hooks/usePublicUnits";
import { ChosenUnit } from "@/pages/ombudsman/OmbudsmanSteps";
import ombudsman from "@/pages/ombudsman/NewOmbudsman.module.css";
import flow from "./flow/flow.module.css";

/** A opção "Não sei": o pedido vai sem secretaria */
const NONE = "nenhuma";
const NONE_LABEL = "Não sei (a prefeitura encaminha)";

interface UnitFieldProps {
  value: string | null;
  onChange: (id: string | null) => void;
  units: PublicUnits;
  /** A secretaria à vista veio do tipo do problema (a pessoa ainda não escolheu) */
  suggested: boolean;
  /** Sem internet a secretaria não vai no pedido (prepareIssue) */
  offline: boolean;
}

/** Sem internet: o campo some e a nota diz o que acontece (nada de "escolhida" que não vai). */
function OfflineUnit() {
  return (
    <p className={flow.note} role="status">
      <IconWifiOff size={20} aria-hidden />
      Sem internet, o pedido vai sem secretaria: a prefeitura encaminha para a secretaria certa.
    </p>
  );
}

/** Secretarias fora do ar: dá para seguir sem escolher (a prefeitura encaminha). */
function UnitsUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={flow.note} role="status">
      <IconAlertTriangle size={20} aria-hidden />
      <div className={ombudsman.retry}>
        <span>Não foi possível carregar as secretarias. Pode enviar assim: a prefeitura encaminha o pedido.</span>
        <button type="button" className={ombudsman.retryButton} onClick={onRetry} data-press>
          <IconRefresh size={18} aria-hidden />
          Tentar de novo
        </button>
      </div>
    </div>
  );
}

/**
 * Para qual secretaria vai o problema (como a unidade na Ouvidoria), mas
 * opcional: "Não sei" é uma opção da lista (voltar a ela não depende do X
 * pequeno do campo) e a prefeitura encaminha.
 */
export function UnitField({ value, onChange, units, suggested, offline }: UnitFieldProps) {
  const chosen = units.units.find((unit) => unit.id === value) ?? null;
  if (offline) return <OfflineUnit />;
  if (units.error) return <UnitsUnavailable onRetry={units.retry} />;
  return (
    <div className={ombudsman.unitField}>
      <Select
        label="Secretaria responsável"
        description="Opcional. Se não souber, deixe “Não sei”: a prefeitura encaminha para a secretaria certa."
        placeholder={units.loading ? "Carregando secretarias…" : NONE_LABEL}
        // Enquanto carrega, sem opções: o campo mostra "Carregando secretarias…", e não um "Não sei" que parece escolhido
        data={units.loading ? [] : [{ value: NONE, label: NONE_LABEL }, ...unitOptions(units.units)]}
        searchable
        allowDeselect={false}
        nothingFoundMessage="Nenhuma secretaria ou unidade com esse nome"
        size="lg"
        disabled={units.loading}
        value={units.loading ? null : (value ?? NONE)}
        onChange={(next) => onChange(next && next !== NONE ? next : null)}
      />
      {chosen && (
        <ChosenUnit unit={chosen} label="Secretaria escolhida" note={suggested ? "Sugerida pelo tipo do problema. Dá para trocar." : undefined} />
      )}
    </div>
  );
}

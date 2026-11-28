import { Select } from "@mantine/core";
import { IconAlertTriangle, IconRefresh } from "@tabler/icons-react";
import type { PublicUnits } from "@/hooks/usePublicUnits";
import { ChosenUnit } from "@/pages/ombudsman/OmbudsmanSteps";
import ombudsman from "@/pages/ombudsman/NewOmbudsman.module.css";
import flow from "./flow/flow.module.css";

interface UnitFieldProps {
  value: string | null;
  onChange: (id: string | null) => void;
  units: PublicUnits;
  /** A secretaria à vista veio do tipo do problema (a pessoa ainda não escolheu) */
  suggested: boolean;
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
 * opcional: quem não sabe deixa em branco e a prefeitura encaminha.
 */
export function UnitField({ value, onChange, units, suggested }: UnitFieldProps) {
  const chosen = units.units.find((unit) => unit.id === value) ?? null;
  if (units.error) return <UnitsUnavailable onRetry={units.retry} />;
  return (
    <div className={ombudsman.unitField}>
      <Select
        label="Secretaria responsável"
        description="Opcional. Se não souber, deixe em branco: a prefeitura encaminha para a secretaria certa."
        placeholder={units.loading ? "Carregando secretarias…" : "Não sei (a prefeitura encaminha)"}
        data={units.units.map((unit) => ({ value: unit.id, label: unit.name }))}
        searchable
        clearable
        nothingFoundMessage="Nenhuma secretaria com esse nome"
        size="lg"
        disabled={units.loading}
        value={value}
        onChange={onChange}
      />
      {chosen && (
        <ChosenUnit unit={chosen} label="Secretaria escolhida" note={suggested ? "Sugerida pelo tipo do problema. Dá para trocar." : undefined} />
      )}
    </div>
  );
}

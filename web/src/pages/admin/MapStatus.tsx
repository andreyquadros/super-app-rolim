import { Button } from "@mantine/core";
import { IconMapPin, IconMapPinExclamation } from "@tabler/icons-react";
import classes from "./BuildingAddress.module.css";
import { statusText } from "./mapStatusText";
import type { AddressLocator } from "./useAddressLocator";

interface MapStatusProps {
  locator: AddressLocator;
  /** O botão "Levar o marcador…" foi tocado (o marcador já foi levado) */
  onOfferTaken: () => void;
}

/**
 * A linha do mapa (o que aconteceu com o marcador, sem vermelho) e a oferta de
 * levar o marcador ao endereço achado quando a busca não pode movê-lo sozinha.
 */
export function MapStatus({ locator, onOfferTaken }: MapStatusProps) {
  const { state } = locator;
  // Ponto fora do município: o mesmo lugar da frase, com destaque (o vermelho fica para o Salvar)
  const outside = state.status.kind === "outside";
  const Icon = outside ? IconMapPinExclamation : IconMapPin;
  // Enquanto procura, a frase de antes fica por baixo, invisível: a linha não encolhe e o mapa não pula
  const held = state.status.kind === "searching" ? state.status.previous : null;
  return (
    <>
      <div className={classes.statusSlot}>
        <p className={classes.status} aria-live="polite" data-testid="situacao-do-mapa" data-kind={state.status.kind}>
          <Icon size={16} aria-hidden />
          <span>{statusText(state.status)}</span>
        </p>
        {held && (
          <p className={`${classes.status} ${classes.statusHeld}`} data-kind={held.kind} aria-hidden>
            <IconMapPin size={16} />
            <span>{statusText(held)}</span>
          </p>
        )}
      </div>
      {state.offer && (
        <Button
          variant="default"
          size="sm"
          className={classes.offer}
          leftSection={<IconMapPin size={16} aria-hidden />}
          // O campo em edição só sai de foco depois do toque: a frase acima não muda de tamanho no meio do clique
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            locator.acceptOffer();
            onOfferTaken();
          }}
        >
          Levar o marcador para este endereço
        </Button>
      )}
    </>
  );
}

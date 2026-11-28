import { Button } from "@mantine/core";
import { IconMapPin, IconMapPinExclamation } from "@tabler/icons-react";
import { useEffect, useRef, type MouseEvent } from "react";
import { isHastyClick } from "@/lib/pressHold";
import classes from "./BuildingAddress.module.css";
import { statusText, UNIT_WORDING, type MapWording } from "./mapStatusText";
import type { AddressLocator } from "./useAddressLocator";

/**
 * A linha não encolhe depois de crescer: uma frase curta logo após uma longa
 * (o toque no mapa depois de "Confira o marcador…") puxaria o mapa para cima
 * entre dois toques seguidos. Com o texto grande do cidadão, a reserva fixa
 * de linhas não basta para as frases longas.
 */
function useNeverShrink(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!enabled || !element || typeof ResizeObserver === "undefined") return undefined;
    let tallest = 0;
    const observer = new ResizeObserver(() => {
      const height = element.getBoundingClientRect().height;
      if (height <= tallest) return;
      tallest = height;
      element.style.minHeight = `${height}px`;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);
  return ref;
}

/** A linha do mapa: o que aconteceu com o marcador, sem vermelho. */
export function MapStatus({ locator, wording = UNIT_WORDING, large = false }: { locator: AddressLocator; wording?: MapWording; large?: boolean }) {
  const slotRef = useNeverShrink(large);
  const { state } = locator;
  // Ponto fora do município: o mesmo lugar da frase, com destaque (o vermelho fica para o Salvar)
  const outside = state.status.kind === "outside";
  const Icon = outside ? IconMapPinExclamation : IconMapPin;
  // Enquanto procura, a frase de antes fica por baixo, invisível: a linha não encolhe e o mapa não pula
  const held = state.status.kind === "searching" ? state.status.previous : null;
  return (
    <div ref={slotRef} className={classes.statusSlot} data-large={large || undefined}>
      <p className={classes.status} aria-live="polite" data-testid="situacao-do-mapa" data-kind={state.status.kind}>
        <Icon size={16} aria-hidden />
        <span>{statusText(state.status, wording)}</span>
      </p>
      {held && (
        <p className={`${classes.status} ${classes.statusHeld}`} data-kind={held.kind} aria-hidden>
          <IconMapPin size={16} />
          <span>{statusText(held, wording)}</span>
        </p>
      )}
    </div>
  );
}

interface MapOfferProps {
  locator: AddressLocator;
  /** O botão "Levar o marcador…" foi tocado (o marcador já foi levado) */
  onOfferTaken: () => void;
  /** Pedido do cidadão: botão de 48 px */
  large?: boolean;
}

/**
 * Logo que aparece, a oferta não aceita o clique do mouse nem o toque: ela entra
 * logo depois do primeiro clique de um duplo clique no mapa (aproximar) ou de um
 * toque duplo, e o segundo, que era para o mapa, levava o marcador da pessoa
 * para o meio da rua, a até 1,5 km. O duplo clique de gente cabe nesse tempo.
 */
export const OFFER_ARM_MS = 500;

/**
 * A oferta de levar o marcador ao endereço achado quando a busca não pode
 * movê-lo sozinha. Flutua sobre o alto do mapa (UnitMapField): aparecer ou
 * sumir não empurra o mapa entre dois cliques seguidos nele.
 */
export function MapOffer({ locator, onOfferTaken, large = false }: MapOfferProps) {
  const { offer } = locator.state;
  if (!offer) return null;
  // Outro endereço achado com a oferta à vista: o botão volta a esperar, como se acabasse de aparecer
  return <OfferButton key={`${offer.point.lat},${offer.point.lng}`} locator={locator} onOfferTaken={onOfferTaken} large={large} />;
}

function OfferButton({ locator, onOfferTaken, large }: MapOfferProps) {
  // Quando entrou na tela (antes disso, nenhum clique é para ele)
  const shownAt = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);
  const take = (event: MouseEvent<HTMLButtonElement>) => {
    // O segundo clique de um duplo clique no mapa caiu no botão que acabou de aparecer: não é uma escolha
    if (isHastyClick(event.detail, performance.now() - shownAt.current, OFFER_ARM_MS)) return;
    locator.acceptOffer();
    onOfferTaken();
  };
  return (
    <div className={classes.offerSlot}>
      <Button
        variant="default"
        size="sm"
        classNames={{ root: classes.offer, label: classes.offerLabel }}
        data-large={large || undefined}
        leftSection={<IconMapPin size={16} aria-hidden />}
        // O campo em edição só sai de foco depois do toque: a frase acima não muda de tamanho no meio do clique
        onMouseDown={(event) => event.preventDefault()}
        onClick={take}
      >
        Levar o marcador para este endereço
      </Button>
    </div>
  );
}

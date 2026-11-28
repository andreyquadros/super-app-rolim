import { Autocomplete, Button, Loader, Select, TextInput } from "@mantine/core";
import type { UseFormReturnType } from "@mantine/form";
import { IconAlertTriangle, IconCrosshair, IconCurrentLocation, IconMapPin, IconMapPinExclamation } from "@tabler/icons-react";
import { useId, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { AimedPicker } from "@/components/map/AimedPicker";
import { CITY_CENTER, CITY_NAME, NEIGHBORHOODS } from "@/config/city";
import { readTypedAddress } from "@/domain/addressLine";
import { STREET_TYPES } from "@/domain/catalog";
import { isInsideMunicipality, type LatLng } from "@/domain/geo";
import { MAX_NUMBER_LENGTH } from "@/domain/streetPrefix";
import { typedAddressFill } from "@/pages/admin/buildingFormModel";
import { MapOffer, MapStatus } from "@/pages/admin/MapStatus";
import { ISSUE_WORDING } from "@/pages/admin/mapStatusText";
import { useShowMovedPin, useTakenOffer } from "@/pages/admin/UnitMapField";
import { useMyLocation } from "@/pages/admin/useMyLocation";
import flow from "./flow/flow.module.css";
import type { IssueFormValues } from "./issueForm";
import classes from "./NewIssue.module.css";
import type { IssueLocator } from "./useIssueLocator";

const MAP_HEIGHT = 300;

type IssueForm = UseFormReturnType<IssueFormValues>;
type AddressPath = "streetType" | "streetName" | "number" | "neighborhood";

interface StepProps {
  form: IssueForm;
  locator: IssueLocator;
}

/** "Usar minha localização": para quem está no lugar (o aviso do aparelho aparece logo abaixo). */
function GpsButton({ gps }: { gps: ReturnType<typeof useMyLocation> }) {
  return (
    <>
      <Button
        variant="light"
        size="lg"
        radius="xl"
        className={classes.gps}
        leftSection={gps.locating ? <Loader size={22} color="var(--button-color)" aria-hidden /> : <IconCurrentLocation size={22} aria-hidden />}
        aria-busy={gps.locating || undefined}
        onClick={() => void gps.locate()}
      >
        {/* O texto não muda durante a procura: o botão não muda de altura nem empurra o mapa */}
        Usar minha localização
      </Button>
      {gps.alert && (
        <p className={flow.note} role="alert">
          <IconAlertTriangle size={20} aria-hidden />
          {gps.alert}
        </p>
      )}
    </>
  );
}

/**
 * Fora do município: o aviso fica enquanto o ponto estiver fora (a linha do
 * mapa troca de frase na próxima busca). Quando a própria linha já diz isso,
 * não repete. Depois do Continuar, o erro do ponto.
 */
function PointError({ form, locator }: StepProps) {
  const { point } = form.values;
  const outside = point !== null && !isInsideMunicipality(point);
  if (outside && locator.state.status.kind !== "outside") {
    return (
      <p className={flow.error} data-flow-error tabIndex={-1}>
        <IconMapPinExclamation size={20} aria-hidden />
        O marcador está fora de {CITY_NAME}. A prefeitura só atende dentro da linha tracejada.
      </p>
    );
  }
  if (!form.errors.point) return null;
  return (
    <p className={flow.error} data-flow-error tabIndex={-1}>
      <IconMapPinExclamation size={20} aria-hidden />
      {form.errors.point}
    </p>
  );
}

/**
 * Mapa do passo 2: o marcador vem da localização do aparelho, do endereço
 * digitado (a rua, quando a pessoa não está no lugar) ou do toque. A linha
 * acima do mapa conta o que aconteceu; a mira e "Marcar o centro" servem a
 * quem usa teclado ou acionador.
 */
function IssueMap({ form, locator }: StepProps) {
  const point = form.values.point;
  const groupId = useId();
  const mapRef = useRef<HTMLDivElement>(null);
  const [center, setCenter] = useState<LatLng>(point ?? CITY_CENTER);
  const gps = useMyLocation(point, locator.onGpsFix, locator);
  useShowMovedPin(mapRef, point, locator.state.source);
  // O botão some depois do toque: o foco vai para o mapa, onde o marcador chegou
  const offer = useTakenOffer(locator.pick, () => mapRef.current?.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true }));

  return (
    // data-map-field: o Continuar traz o mapa à vista quando o marcador chega durante a espera
    <div role="group" aria-labelledby={groupId} className={classes.mapGroup} data-map-field>
      <h2 id={groupId} className="visually-hidden">
        Local no mapa
      </h2>
      <GpsButton gps={gps} />
      <MapStatus locator={locator} wording={ISSUE_WORDING} large />
      <div
        ref={mapRef}
        className={classes.mapSlot}
        data-testid="mapa-do-problema"
        data-source={locator.state.source}
        data-lat={point?.lat.toFixed(6)}
        data-lng={point?.lng.toFixed(6)}
      >
        <MapOffer locator={locator} onOfferTaken={offer.taken} large />
        <AimedPicker aim="always" className={classes.map} value={point} onChange={offer.pick} height={MAP_HEIGHT} onCenterChange={setCenter} />
      </div>
      <Button
        variant="default"
        size="lg"
        radius="xl"
        className={classes.center}
        leftSection={<IconCrosshair size={22} aria-hidden />}
        onClick={() => locator.pick({ ...center })}
      >
        Marcar o centro do mapa
      </Button>
      <OfferNote locator={locator} />
      <PointError form={form} locator={locator} />
    </div>
  );
}

/**
 * O que fazer com "Levar o marcador para este endereço" (no alto do mapa).
 * Fica abaixo do mapa: aparecer ou sumir não o empurra entre dois toques.
 */
function OfferNote({ locator }: { locator: IssueLocator }) {
  if (!locator.state.offer) return null;
  return (
    <p className={flow.note} data-testid="oferta-do-mapa" role="status">
      <IconMapPin size={20} aria-hidden />
      Se o problema é na rua digitada, toque em “Levar o marcador para este endereço”, no alto do mapa. Se é onde o marcador está, toque em
      Continuar.
    </p>
  );
}

/** Enter num campo do endereço procura no mapa (com a lista do Tipo ou do Bairro aberta, escolhe a opção). */
function enterSearches(event: KeyboardEvent<HTMLInputElement>, search: () => void) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  if (event.currentTarget.getAttribute("aria-expanded") === "true") return;
  event.preventDefault();
  search();
}

/** Endereço inteiro no Logradouro ("Av. Curitiba, 4447 - Centro"): cada pedaço vai para o seu campo. */
function splitStreetField(form: IssueForm, locator: IssueLocator) {
  const values = form.getValues();
  const line = readTypedAddress(values.streetName, { streetType: values.streetType, hasNumber: values.number.trim() !== "" });
  if (!line) return;
  const changes = typedAddressFill(values, line);
  (Object.keys(changes) as AddressPath[]).forEach((key) => form.setFieldValue(key, changes[key] ?? ""));
  if (changes.streetType) locator.chooseType();
}

/** Os campos procuram no mapa ao sair deles ou com Enter, nunca a cada tecla. */
function addressProps(form: IssueForm, locator: IssueLocator, path: AddressPath) {
  const props = form.getInputProps(path);
  const leave = () => {
    if (path === "streetName") {
      splitStreetField(form, locator);
      locator.streetLeft();
    }
    locator.search(locator.query());
  };
  return {
    ...props,
    onChange: (value: unknown) => {
      if (path === "streetType") locator.chooseType();
      props.onChange(value);
    },
    onBlur: (event: FocusEvent<HTMLInputElement>) => {
      props.onBlur?.(event);
      leave();
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => enterSearches(event, leave),
  };
}

function AddressFields({ form, locator }: StepProps) {
  return (
    <section className={flow.fields} aria-labelledby="endereco-titulo">
      <h2 id="endereco-titulo" className={flow.sectionTitle}>
        Endereço
      </h2>
      <div className={flow.fieldRow}>
        <div data-narrow>
          <Select label="Tipo" data={[...STREET_TYPES]} allowDeselect={false} size="lg" {...addressProps(form, locator, "streetType")} />
        </div>
        <TextInput label="Logradouro" placeholder="Ex.: Norte Sul" maxLength={160} size="lg" {...addressProps(form, locator, "streetName")} />
      </div>
      <div className={flow.fieldRow}>
        <div data-narrow>
          <TextInput
            label="Número"
            description="Opcional"
            inputWrapperOrder={["label", "input", "description", "error"]}
            placeholder="Sem número"
            maxLength={MAX_NUMBER_LENGTH}
            size="lg"
            {...addressProps(form, locator, "number")}
          />
        </div>
        <Autocomplete label="Bairro" data={[...NEIGHBORHOODS]} limit={8} maxLength={120} size="lg" {...addressProps(form, locator, "neighborhood")} />
      </div>
      <TextInput
        label="Ponto de referência"
        description="Opcional. Ex.: em frente à escola, perto do semáforo da praça"
        maxLength={200}
        size="lg"
        {...form.getInputProps("complement")}
      />
    </section>
  );
}

/** Passo 2: ponto no mapa (localização, endereço digitado ou toque) e o endereço. */
export function LocationStep({ form, locator }: StepProps) {
  return (
    <>
      <IssueMap form={form} locator={locator} />
      <AddressFields form={form} locator={locator} />
    </>
  );
}

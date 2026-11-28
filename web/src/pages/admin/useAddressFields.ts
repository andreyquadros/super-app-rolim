import type { UseFormReturnType } from "@mantine/form";
import { useRef, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { readAddressText, readTypedAddress, type TypedContext } from "@/domain/addressLine";
import { isCityOnly } from "@/domain/addressText";
import { distanceMeters, type LatLng } from "@/domain/geo";
import type { GeolocationFix } from "@/hooks/useGeolocation";
import { GPS_ACCURACY_WARN_METERS, isPreciseFix, streetKeyOf } from "./addressLocator";
import { cepFill, gpsFill, typedAddressFill, type AddressFields, type AddressStart, type BuildingValues } from "./buildingFormModel";
import type { CepFieldHandle, CepFound } from "./CepField";
import { gpsProblem } from "./mapStatusText";
import type { BuildingLocator } from "./useBuildingLocator";

type AddressPath = keyof AddressFields;

/** O que os campos do endereço precisam do formulário */
interface Fields {
  form: UseFormReturnType<BuildingValues>;
  start: AddressStart;
  locator: BuildingLocator;
  cep: RefObject<CepFieldHandle | null>;
}

const fill = (form: Fields["form"], changes: Partial<AddressFields>) =>
  (Object.keys(changes) as AddressPath[]).forEach((key) => form.setFieldValue(key, changes[key] ?? ""));

const contextOf = (values: AddressFields): TypedContext => ({ streetType: values.streetType, hasNumber: values.number.trim() !== "" });

/** Enter num campo do endereço procura no mapa (e não envia o formulário). */
function enterSearches(event: KeyboardEvent<HTMLInputElement>, search: () => void) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  // Lista de opções aberta (Tipo, Bairro): o Enter escolhe a opção
  if (event.currentTarget.getAttribute("aria-expanded") === "true") return;
  event.preventDefault();
  search();
}

/**
 * Endereço inteiro no Logradouro ("Av. Curitiba, 4447 - Centro, Rolim de
 * Moura - RO, 76940-000" ou "Av. Curitiba 4447"): cada pedaço vai para o seu
 * campo e o CEP, para o campo do CEP. Sem isso o mapa procuraria o texto todo.
 */
function splitStreetField({ form, start, locator, cep }: Fields) {
  const values = form.getValues();
  if (values.streetName === start.fields.streetName) return;
  const line = readTypedAddress(values.streetName, contextOf(values));
  if (!line) return;
  const changes = typedAddressFill(values, line);
  fill(form, changes);
  if (changes.streetType) locator.chooseType();
  if (line.cep) cep.current?.offer(line.cep);
}

/** Os campos procuram no mapa ao sair deles ou com Enter, nunca a cada tecla. */
function fieldProps(fields: Fields, path: AddressPath) {
  const { form, locator } = fields;
  const props = form.getInputProps(path);
  const leave = () => {
    if (path === "streetName") splitStreetField(fields);
    locator.search(form.getValues());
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

/**
 * Endereço do ponto do GPS, só nos campos vazios. Resposta que chega depois
 * de a pessoa levar o marcador para longe é de outro lugar: fica de fora. Com
 * o dedo no Salvar ou no mapa, os campos e a frase do mapa (uma linha a mais)
 * esperam o fim do toque, e só então a distância é conferida.
 */
async function fillFromPoint({ form, locator }: Fields, point: LatLng) {
  const found = await locator.reverse(point);
  if (!found) return;
  locator.hold.run(() => {
    const values = form.getValues();
    if (!values.point || distanceMeters(values.point, point) > GPS_ACCURACY_WARN_METERS) return;
    const changes = gpsFill(values, found);
    if (Object.keys(changes).length === 0) return;
    fill(form, changes);
    const filled = form.getValues();
    locator.filledByGps(changes.streetName ? streetKeyOf(filled.streetType, filled.streetName) : null);
    // A rua veio do próprio ponto: sair do campo não precisa procurar de novo
    if (changes.streetName) locator.markSearched(filled);
  });
}

/**
 * Endereço escrito ou colado no CEP (o primeiro campo): o CEP fica no campo
 * dele e a rua vai para o Logradouro, se ele estiver vazio, com o foco junto.
 */
function cepTextToStreet({ form, locator }: Fields, street: HTMLInputElement | null, text: string) {
  const values = form.getValues();
  const line = readAddressText(text, contextOf(values));
  // Logradouro já escrito fica; só a cidade e o estado não são rua
  if (values.streetName.trim() !== "" || !/\p{L}/u.test(line.street) || isCityOnly(line.street)) return;
  const changes = typedAddressFill(values, line);
  fill(form, changes);
  if (changes.streetType) locator.chooseType();
  street?.focus();
  locator.search(form.getValues());
}

/**
 * Os campos do endereço ligados ao mapa: sair de um campo procura, o CEP
 * preenche e leva adiante, o GPS marca o ponto e completa o que está vazio.
 */
export function useAddressFields(form: Fields["form"], start: AddressStart, locator: BuildingLocator) {
  const streetRef = useRef<HTMLInputElement>(null);
  const numberRef = useRef<HTMLInputElement>(null);
  const cep = useRef<CepFieldHandle>(null);
  const fromCep = useRef<Partial<AddressFields>>({});
  const fields: Fields = { form, start, locator, cep };
  const goOn = (hasStreet: boolean) => (hasStreet ? numberRef : streetRef).current?.focus();

  const onCepFound = (result: CepFound, focused: boolean) => {
    const changes = cepFill(form.getValues(), fromCep.current, { ...result.street, neighborhood: result.neighborhood });
    fromCep.current = { ...fromCep.current, ...changes };
    fill(form, changes);
    if (changes.streetType) locator.chooseType(); // o tipo dos Correios vale mais que o do mapa
    // Quem começou pelo CEP segue para o próximo campo que falta
    if (focused) goOn(Boolean(result.street));
    if (result.street) locator.search(form.getValues());
  };

  // Ponto que não serve (fora da cidade, impreciso demais) nem entra no mapa: o aviso explica
  const onGpsFix = ({ point, accuracy }: GeolocationFix): string | null => {
    const problem = gpsProblem(point, accuracy);
    if (problem) return problem;
    locator.placeByGps(point, accuracy);
    if (isPreciseFix(accuracy)) void fillFromPoint(fields, point);
    return null;
  };

  return {
    streetRef,
    numberRef,
    cep,
    goOn,
    onCepFound,
    onGpsFix,
    // Fora do município, a linha do mapa avisa (o erro em vermelho fica para o Salvar)
    onPick: locator.placeByHand,
    onCepText: (text: string) => cepTextToStreet(fields, streetRef.current, text),
    fieldProps: (path: AddressPath) => fieldProps(fields, path),
  };
}

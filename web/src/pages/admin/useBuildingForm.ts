import { useForm, type UseFormReturnType } from "@mantine/form";
import { notifications } from "@mantine/notifications";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { saveBuilding } from "@/data/buildings";
import { formatPhone } from "@/domain/documents";
import type { Building, BuildingType } from "@/domain/types";
import { errorMessage } from "@/lib/errors";
import { reveal } from "@/lib/reveal";
import { addressStart, buildingPayload, type AddressStart, type BuildingValues } from "./buildingFormModel";
import { buildingErrors } from "./buildingRules";
import type { AddressLocator, SeenPin } from "./useAddressLocator";

/** Sem resposta do servidor nesse tempo, a gaveta fecha: a gravação fica na fila do aparelho */
const QUEUED_AFTER_MS = 8000;
/** O toque no Salvar vale para o envio que vem logo depois dele (um toque arrastado para fora não envia) */
const PRESS_FRESH_MS = 10_000;
/** Primeiro campo com erro, na ordem da tela (o mapa, quando falta o ponto). O aviso do CEP não conta. */
const FIRST_INVALID = 'input[aria-invalid="true"]:not([data-advisory]), [data-invalid] .leaflet-container';
/** O bloco do mapa: título, linha do mapa e o mapa (UnitMapField) */
const MAP_FIELD = "[data-map-field]";

/** O dado salvo vira os valores do formulário (o endereço dividido em campos). */
export function useBuildingForm(building: Building | null, defaultType: BuildingType) {
  // Endereço salvo dividido em campos (ou guardado como está, se foi digitado livre)
  const [start] = useState(() => addressStart(building?.address));
  const form = useForm<BuildingValues>({
    initialValues: {
      name: building?.name ?? "",
      type: building?.type ?? defaultType,
      ...start.fields,
      point: building ? { lat: building.lat, lng: building.lng } : null,
      phones: building?.phones.map((p) => ({ type: p.type, number: formatPhone(p.number) })) ?? [],
      openingHours: building?.openingHours ?? "",
      ownerIds: building?.ownerIds ?? [],
      isOpen: building?.isOpen ?? true,
      isOnDuty: building?.isOnDuty ?? false,
      active: building?.active ?? true,
    },
    // Os mesmos limites do banco (buildingRules.ts): nada passa aqui e falha lá
    validate: (values) => buildingErrors(start, values),
  });
  return { form, start };
}

/** O erro aparece longe de onde a pessoa tocou: o foco e a tela vão até ele. */
function focusFirstInvalid(root: HTMLElement | null) {
  const target = root?.querySelector<HTMLElement>(FIRST_INVALID);
  if (!target) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "center" });
}

/** O marcador chegou durante o Salvar: a linha do mapa e o mapa à vista, com o foco no mapa. */
function revealMap(root: HTMLElement | null) {
  const field = root?.querySelector<HTMLElement>(MAP_FIELD);
  if (!field) return;
  field.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true });
  reveal(field);
}

/**
 * Espera o servidor confirmar. Sem internet (ou sem resposta em 8 s) a
 * gravação já está na fila do aparelho (cache do Firestore) e segue sozinha.
 */
function saveOrQueue(save: Promise<unknown>): Promise<"saved" | "queued"> {
  if (!navigator.onLine) return Promise.resolve("queued");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"queued">((resolve) => {
    timer = setTimeout(() => resolve("queued"), QUEUED_AFTER_MS);
  });
  return Promise.race([save.then(() => "saved" as const), late]).finally(() => clearTimeout(timer));
}

const failed = (e: unknown) => notifications.show({ title: "Não foi possível salvar", message: errorMessage(e), color: "barro" });

interface SaveContext {
  form: UseFormReturnType<BuildingValues>;
  start: AddressStart;
  buildingId: string | null;
  locator: Pick<AddressLocator, "settle">;
  alive: RefObject<boolean>;
  onInvalid: () => void;
  /** A busca pôs ou levou o marcador durante a espera: nada é salvo ainda */
  onPointMoved: () => void;
  onDone: () => void;
}

async function persist({ form, start, buildingId, locator, alive, onInvalid, onPointMoved, onDone }: SaveContext, seen?: SeenPin) {
  // O Salvar tira o foco do campo e começa a busca do endereço: o marcador espera por ela
  const outcome = await locator.settle(form.getValues(), seen);
  // Cancelar ou Esc durante a espera: a gaveta fechou e nada é salvo
  if (outcome === "closed" || !alive.current) return;
  // Ponto que a pessoa não viu não vai para o banco: ela confere e toca em Salvar de novo
  if (outcome === "moved") return onPointMoved();
  if (form.validate().hasErrors) return onInvalid();
  const values = form.getValues();
  if (!values.point) return;
  const save = saveBuilding(buildingId, buildingPayload(start, { ...values, point: values.point }));
  if ((await saveOrQueue(save)) === "queued") {
    notifications.show({ message: "Sem conexão agora: a unidade fica guardada neste aparelho e é enviada quando a internet voltar.", color: "ipe" });
    save.then(() => notifications.show({ message: "Unidade enviada e salva.", color: "mata" }), failed);
  } else {
    notifications.show({ message: "Unidade salva.", color: "mata" });
  }
  if (alive.current) onDone();
}

/** Depois da pintura: aí os campos já estão marcados (ou a frase do mapa, trocada) */
function useAfterPaint(root: RefObject<HTMLElement | null>, act: (root: HTMLElement | null) => void) {
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries > 0) act(root.current);
  }, [tries, root, act]);
  return () => setTries((n) => n + 1);
}

/**
 * O marcador no instante do toque no Salvar. O toque tira o foco do campo do
 * endereço, e uma resposta já guardada da busca move o marcador ali mesmo,
 * antes do envio: comparado com o de agora, esse ponto passaria sem ser visto.
 * O teclado não precisa disso: o campo saiu de foco num Tab de antes, à vista.
 */
function useSavePress(form: SaveContext["form"]) {
  const pressed = useRef<(SeenPin & { at: number }) | null>(null);
  const press = () => {
    pressed.current = { point: form.getValues().point, at: Date.now() };
  };
  const take = (): SeenPin | undefined => {
    const last = pressed.current;
    pressed.current = null;
    return last && Date.now() - last.at <= PRESS_FRESH_MS ? { point: last.point } : undefined;
  };
  return { press, take };
}

/** O Salvar: espera a busca do endereço, valida (levando o foco ao erro) e grava. */
export function useSaveBuilding(context: Omit<SaveContext, "alive" | "onInvalid" | "onPointMoved"> & { formRef: RefObject<HTMLFormElement | null> }) {
  const [busy, setBusy] = useState(false);
  const savePress = useSavePress(context.form);
  const onInvalid = useAfterPaint(context.formRef, focusFirstInvalid);
  const onPointMoved = useAfterPaint(context.formRef, revealMap);
  // O botão não fica desabilitado (o foco se perderia): repetir o toque não faz nada
  const saving = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const seen = savePress.take();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await persist({ ...context, alive, onInvalid, onPointMoved }, seen);
    } catch (e: unknown) {
      failed(e);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return { busy, submit, pressSave: savePress.press };
}

import { useForm, type UseFormReturnType } from "@mantine/form";
import { IconWifiOff } from "@tabler/icons-react";
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { SubmittedPanel } from "@/components/SubmittedPanel";
import { uploadIssuePhoto } from "@/data/files";
import { createIssue, newIssueId } from "@/data/requests";
import { suggestedUnit } from "@/domain/catalog";
import type { Building } from "@/domain/types";
import { useOnline } from "@/hooks/useOnline";
import { usePressHold } from "@/hooks/usePressHold";
import { usePublicUnits, type PublicUnits } from "@/hooks/usePublicUnits";
import { reveal } from "@/lib/reveal";
import { PIN_LOOK_MS } from "@/pages/admin/seenPin";
import { CategoryStep } from "./CategoryStep";
import { DetailsStep } from "./DetailsStep";
import { FlowFrame } from "./flow/FlowFrame";
import flowCss from "./flow/flow.module.css";
import { REVIEW_FIELDS, useFlow, type Flow, type Prepared } from "./flow/useFlow";
import { INITIAL_ISSUE, ISSUE_TOTAL_STEPS, issueDraft, issueReachableStep, issueValidators, STEP_FIELDS, type IssueDraft, type IssueFormValues } from "./issueForm";
import { LocationStep } from "./LocationStep";
import { ReviewStep } from "./ReviewStep";
import { useIssueLocator, type IssueLocator } from "./useIssueLocator";

const QUESTIONS = ["Qual é o problema?", "Onde fica?", "Conte o que aconteceu", "Confira e envie"] as const;
const LEADS = [
  "Toque no tipo que mais combina. Na dúvida, escolha “Outro problema”.",
  "Não está no lugar? Sem problema: digite a rua e o mapa vai até ela. Dá para arrastar o marcador.",
  "Quanto mais detalhes, mais fácil para a equipe resolver.",
  "Veja se está tudo certo antes de enviar.",
] as const;

const PHOTO_NEEDS_ONLINE = "Para enviar foto é preciso estar conectado. Remova a foto ou tente quando tiver internet.";
const SEND_FAILED = "Não foi possível enviar. Verifique a conexão e tente novamente.";
const UNIT_AGAIN = "A secretaria escolhida saiu da lista. Escolha outra ou “Não sei” antes de enviar.";

type IssueForm = UseFormReturnType<IssueFormValues>;

/**
 * Checagem final: campos válidos, a secretaria ainda na lista e, com foto,
 * internet para enviá-la. Sem internet o pedido vai sem secretaria (a
 * prefeitura encaminha): a lista do aparelho pode ser velha, e uma unidade
 * renomeada ou desativada faria o servidor recusar o pedido na sincronização,
 * sem ninguém ver.
 */
function prepareIssue(form: IssueForm, id: string, photo: Blob | null, online: boolean, units: readonly Building[]): Prepared<IssueDraft> {
  if (form.validate().hasErrors) return { error: REVIEW_FIELDS };
  const buildingId = online ? form.values.buildingId : null;
  const unit = buildingId ? (units.find((b) => b.id === buildingId) ?? null) : null;
  if (buildingId && !unit) return { error: UNIT_AGAIN };
  const draft = issueDraft(form.values, id, unit);
  if (!draft) return { error: REVIEW_FIELDS };
  if (photo && !online) return { error: PHOTO_NEEDS_ONLINE };
  return { payload: draft };
}

/**
 * A secretaria vem escolhida pelo tipo do problema (o animal vai para o Meio
 * Ambiente) até a pessoa escolher outra ou apagar: depois disso vale a dela.
 */
function useUnitChoice(form: IssueForm, list: PublicUnits) {
  const [chosenByHand, setChosenByHand] = useState(false);
  const { units, loading, error } = list;
  const category = form.values.category;
  const suggestion = category ? (suggestedUnit(category, units)?.id ?? null) : null;
  useEffect(() => {
    if (!chosenByHand && form.getValues().buildingId !== suggestion) form.setFieldValue("buildingId", suggestion);
    // `form` é estável: reage à sugestão e à escolha da pessoa
  }, [suggestion, chosenByHand]); // eslint-disable-line react-hooks/exhaustive-deps
  // A secretaria escolhida saiu da lista (desativada no meio do caminho): o campo volta a "Não sei"
  const chosen = form.values.buildingId;
  const gone = !loading && !error && chosen !== null && !units.some((b) => b.id === chosen);
  useEffect(() => {
    // Sem escolha dela, vale a sugestão da lista nova (que pode ser outra unidade)
    if (gone) form.setFieldValue("buildingId", chosenByHand ? null : suggestion);
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    suggested: !chosenByHand && suggestion !== null && form.values.buildingId === suggestion,
    choose: (id: string | null) => {
      setChosenByHand(true);
      form.setFieldValue("buildingId", id);
    },
  };
}

function OfflineNote({ photo, onRemovePhoto }: { photo: Blob | null; onRemovePhoto: () => void }) {
  return (
    <p className={flowCss.note}>
      <IconWifiOff size={20} aria-hidden />
      {photo ? (
        <span>
          Sem internet não dá para enviar foto.{" "}
          <button type="button" className={flowCss.inlineLink} onClick={onRemovePhoto}>
            Remover a foto
          </button>{" "}
          ou espere a conexão voltar.
        </span>
      ) : (
        "Você está sem internet. O pedido fica guardado no celular e é enviado sozinho quando a conexão voltar."
      )}
    </p>
  );
}

/** A secretaria que vai no pedido, como a revisão mostra (sem internet, nenhuma: prepareIssue) */
function reviewedUnit(buildingId: string | null, units: readonly Building[], online: boolean): string | null {
  if (!buildingId || !online) return null;
  return units.find((b) => b.id === buildingId)?.name ?? null;
}

/** O passo do mapa e do endereço */
const LOCATION_STEP = 2;

/** O marcador chegou durante o Continuar: a linha do mapa e o mapa à vista, com o foco no mapa. */
function revealMap(root: HTMLElement | null) {
  const field = root?.querySelector<HTMLElement>("[data-map-field]");
  if (!field) return;
  field.querySelector<HTMLElement>(".leaflet-container")?.focus({ preventScroll: true });
  reveal(field);
}

/**
 * Antes de sair do passo do local: o Continuar tira o foco do campo e começa a
 * busca da rua, então espera a resposta. Se ela levou o marcador, a pessoa
 * confere antes de seguir (e um segundo toque logo em seguida não pula a
 * conferência).
 */
function useLocationCheck(locator: IssueLocator, root: RefObject<HTMLDivElement | null>) {
  const stoppedAt = useRef(Number.NEGATIVE_INFINITY);
  // A oferta de levar o marcador pela qual o Continuar já parou uma vez
  const offerShown = useRef<string | null>(null);
  const stop = () => {
    stoppedAt.current = performance.now();
    window.requestAnimationFrame(() => revealMap(root.current));
    return false;
  };
  const offerNow = () => {
    const { offer } = locator.current();
    return offer ? `${offer.point.lat},${offer.point.lng}` : null;
  };
  const check = async (): Promise<boolean> => {
    // Espera a rua mesmo com o marcador do GPS ou do toque: ela não o move, mas pode oferecer levá-lo
    const outcome = await locator.settle(locator.query(), undefined, { waitForSearch: true });
    if (outcome === "moved") return stop();
    if (outcome !== "ready") return false;
    // A rua digitada é outra que a do marcador (o GPS marcou onde ela está, longe do problema):
    // o Continuar para uma vez por oferta, com a linha pedindo o toque de novo e o mapa à
    // vista. A oferta podia estar fora da tela (teclado aberto): à vista não quer dizer vista.
    const offer = offerNow();
    if (offer && offer !== offerShown.current) {
      offerShown.current = offer;
      locator.askToConfirm();
      return stop();
    }
    return true;
  };
  return (step: number): Promise<boolean> | boolean => {
    if (step !== LOCATION_STEP) return true;
    // Ainda não deu tempo de ver o marcador que o Continuar anterior pediu para conferir
    if (performance.now() - stoppedAt.current < PIN_LOOK_MS) return false;
    return check();
  };
}

interface IssueStepsProps {
  wizard: Flow;
  form: IssueForm;
  headingId: string;
  photo: Blob | null;
  onPhotoChange: (photo: Blob | null) => void;
  online: boolean;
  units: PublicUnits;
  unitChoice: ReturnType<typeof useUnitChoice>;
  locator: IssueLocator;
}

/** Conteúdo do passo atual. */
function IssueSteps({ wizard, form, headingId, photo, onPhotoChange, online, units, unitChoice, locator }: IssueStepsProps) {
  const { step, move } = wizard;
  const last = step === ISSUE_TOTAL_STEPS;
  return (
    <>
      {step === 1 && (
        <CategoryStep
          value={form.values.category}
          onSelect={(category) => {
            form.setFieldValue("category", category);
            move(2);
          }}
          labelledBy={headingId}
        />
      )}
      {step === LOCATION_STEP && <LocationStep form={form} locator={locator} />}
      {step === 3 && (
        <DetailsStep
          form={form}
          photo={photo}
          onPhotoChange={onPhotoChange}
          onError={wizard.setError}
          online={online}
          units={units}
          unitSuggested={unitChoice.suggested}
          onUnitChange={unitChoice.choose}
        />
      )}
      {last && (
        <ReviewStep
          values={form.values}
          photo={photo}
          onEdit={move}
          unitName={reviewedUnit(form.values.buildingId, units.units, online)}
          unitDroppedOffline={!online && form.values.buildingId !== null}
        />
      )}
      {last && !online && <OfflineNote photo={photo} onRemovePhoto={() => onPhotoChange(null)} />}
    </>
  );
}

/** /zeladoria/nova: problema na rua em 4 passos (?passo=N). */
export default function NewIssuePage() {
  const online = useOnline();
  const headingId = useId();
  const issueId = useMemo(() => newIssueId(), []);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const form = useForm<IssueFormValues>({ initialValues: INITIAL_ISSUE, validate: issueValidators });
  const units = usePublicUnits();
  const unitChoice = useUnitChoice(form, units);
  const locator = useIssueLocator(form);
  // Com o dedo no mapa, num campo ou no Continuar, a resposta da busca espera o fim do toque
  const rootRef = useRef<HTMLDivElement>(null);
  usePressHold(rootRef, locator.hold);
  const beforeNext = useLocationCheck(locator, rootRef);
  const wizard = useFlow({
    form,
    total: ISSUE_TOTAL_STEPS,
    reachable: issueReachableStep(form.values),
    stepFields: STEP_FIELDS,
    dirty: form.isDirty() || photo !== null,
    online,
    beforeNext,
  });

  const submit = () =>
    void wizard.send(
      () => prepareIssue(form, issueId, photo, online, units.units),
      async (draft, author) => {
        const photoPath = photo ? await uploadIssuePhoto(author.uid, issueId, photo) : null;
        return createIssue({ ...draft, photoPath }, author);
      },
      SEND_FAILED,
    );

  if (wizard.sent) {
    const { id, protocol, pendingSync } = wizard.sent;
    return <SubmittedPanel protocol={protocol} detailPath={`/protocolos/zeladoria/${id}`} pendingSync={pendingSync} kindLabel="Problema na rua" />;
  }

  return (
    <FlowFrame flow={wizard} rootRef={rootRef} headingId={headingId} question={QUESTIONS[wizard.step - 1]} lead={LEADS[wizard.step - 1]} onSubmit={submit}>
      <IssueSteps
        wizard={wizard}
        form={form}
        headingId={headingId}
        photo={photo}
        onPhotoChange={setPhoto}
        online={online}
        units={units}
        unitChoice={unitChoice}
        locator={locator}
      />
    </FlowFrame>
  );
}

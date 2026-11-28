import { IconAlertTriangle } from "@tabler/icons-react";
import { useEffect, useRef, type MouseEvent, type ReactNode, type Ref } from "react";
import { isHastyClick } from "@/lib/pressHold";
import { DiscardSheet, FlowFooter, StepHeading } from "./FlowParts";
import type { Flow } from "./useFlow";
import classes from "./flow.module.css";

interface FlowFrameProps {
  flow: Flow;
  /** A página inteira do fluxo (passo e rodapé): o mapa liga a ela os toques em andamento */
  rootRef?: Ref<HTMLDivElement>;
  headingId: string;
  question: string;
  lead: ReactNode;
  /** "Enviar pedido" no último passo */
  onSubmit: () => void;
  /** Conteúdo do passo atual */
  children: ReactNode;
}

/**
 * "Enviar pedido" fica no lugar do "Continuar": o segundo toque de um toque
 * duplo no Continuar do passo anterior caía nele e enviava sem a revisão. Logo
 * que a revisão aparece, o clique do mouse ou do dedo não envia (o teclado sim).
 */
const SUBMIT_ARM_MS = 500;

/** O envio ignora o clique que chega logo depois de a revisão aparecer. */
function useArmedSubmit(last: boolean, onSubmit: () => void) {
  const shownAt = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    shownAt.current = last ? performance.now() : Number.POSITIVE_INFINITY;
  }, [last]);
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (isHastyClick(event.detail, performance.now() - shownAt.current, SUBMIT_ARM_MS)) return;
    onSubmit();
  };
}

/** Moldura de um passo: pergunta, conteúdo, aviso, rodapé fixo e folha de descarte. */
export function FlowFrame({ flow, rootRef, headingId, question, lead, onSubmit, children }: FlowFrameProps) {
  const { step, total, direction, headingRef, error, move, next, checking, submitting, discard } = flow;
  const last = step === total;
  const submit = useArmedSubmit(last, onSubmit);

  return (
    <div ref={rootRef} className={classes.page}>
      <div key={step} className={classes.step} data-dir={direction === "none" ? undefined : direction}>
        <StepHeading id={headingId} step={step} total={total} title={question} lead={lead} headingRef={headingRef} />
        {children}
      </div>

      {error && (
        <p className={classes.error} role="alert">
          <IconAlertTriangle size={20} aria-hidden />
          {error}
        </p>
      )}

      {step > 1 && <FlowFooter onBack={() => move(step - 1)} onNext={last ? submit : () => next()} submit={last} loading={submitting} checking={checking} />}
      <DiscardSheet open={discard.open} onCancel={discard.keep} onDiscard={discard.leave} />
    </div>
  );
}

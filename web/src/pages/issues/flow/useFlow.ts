import type { UseFormReturnType } from "@mantine/form";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useAuth } from "@/auth/AuthContext";
import type { Created } from "@/data/requests";
import type { Actor } from "@/domain/types";
import { useChrome } from "@/layouts/chrome/chromeContext";
import { errorMessage } from "@/lib/errors";
import { focusFirstError } from "./FlowParts";
import { useStepFlow, type StepFlow } from "./useStepFlow";

export interface FlowSent {
  id: string;
  protocol: string;
  /** Enviado sem internet: fica no aparelho até a conexão voltar */
  pendingSync: boolean;
}

/** Checagem final antes do envio: o que enviar ou o aviso para a pessoa. */
export type Prepared<P> = { payload: P } | { error: string };

export const REVIEW_FIELDS = "Revise os campos destacados antes de enviar.";
/** Espera do "Continuar" que já mostra o indicador girando */
const CHECKING_SHOWN_AFTER_MS = 150;
const SESSION_ENDED = "Sua sessão terminou. Entre de novo para enviar o pedido.";

type Send = <P>(prepare: () => Prepared<P>, create: (payload: P, author: Actor) => Promise<Created> | Created, failure: string) => Promise<void>;

interface FlowOptions<T> {
  form: UseFormReturnType<T>;
  total: number;
  /** Último passo que pode ser aberto com o que já foi preenchido */
  reachable: number;
  /** Campos validados em cada passo (o último, a revisão, não tem) */
  stepFields: ReadonlyArray<ReadonlyArray<keyof T & string>>;
  /** Algo preenchido: o X pergunta antes de descartar */
  dirty: boolean;
  online: boolean;
  /**
   * Antes de validar o passo no "Continuar" (ex.: esperar a busca do endereço
   * mover o marcador). false: fica no passo, a pessoa confere. Um booleano na
   * hora (nada a esperar) segue sem o indicador de espera.
   */
  beforeNext?: (step: number) => Promise<boolean> | boolean;
}

export interface Flow extends Pick<StepFlow, "step" | "direction" | "headingRef"> {
  total: number;
  error: string | null;
  setError: (message: string | null) => void;
  /** Vai a um passo (limpa o aviso da tela) */
  move: (step: number) => void;
  /** "Continuar": valida os campos do passo e avança */
  next: () => void;
  /** O "Continuar" espera algo (beforeNext) antes de validar */
  checking: boolean;
  sent: FlowSent | null;
  submitting: boolean;
  send: Send;
  discard: { open: boolean; keep: () => void; leave: () => void };
}

/** Envio comum: autor da sessão, espera do servidor só com internet e Voltar que sai do fluxo. */
function useSend(online: boolean, setError: (message: string | null) => void, rewind: () => void) {
  const { user, profile } = useAuth();
  const [sent, setSent] = useState<FlowSent | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const send: Send = async (prepare, create, failure) => {
    if (!user || !profile) {
      setError(SESSION_ENDED);
      return;
    }
    const prepared = prepare();
    if ("error" in prepared) {
      setError(prepared.error);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await create(prepared.payload, { uid: user.uid, name: profile.fullName });
      // Sem internet o Firestore guarda no aparelho e envia sozinho depois
      if (online) await created.committed;
      else created.committed.catch(() => undefined);
      setSent({ id: created.id, protocol: created.protocol, pendingSync: !online });
      // O Voltar depois do envio sai do fluxo em vez de refazer os passos
      rewind();
    } catch (e: unknown) {
      setError(errorMessage(e, failure));
    } finally {
      setSubmitting(false);
    }
  };

  return { sent, submitting, send };
}

/** X da barra: com algo preenchido, confirma antes de jogar fora. */
function useDiscard(dirty: boolean, exit: () => void) {
  const [open, setOpen] = useState(false);
  const request = useCallback(() => (dirty ? setOpen(true) : exit()), [dirty, exit]);
  const keep = useCallback(() => setOpen(false), []);
  return { open, request, keep };
}

/**
 * Estado dos fluxos em passos (Problema na rua e Ouvidoria): passo no
 * endereço, avisos, envio, folha de descarte e a barra de progresso.
 */
/**
 * O "Continuar" com a espera de `beforeNext`: um toque por vez (o botão não
 * fica desabilitado, o foco se perderia) e nada de avançar se a pessoa voltou
 * de passo no meio da espera.
 */
function useNext<T>(
  step: number,
  form: UseFormReturnType<T>,
  stepFields: FlowOptions<T>["stepFields"],
  move: (step: number) => void,
  moves: RefObject<number>,
  beforeNext?: FlowOptions<T>["beforeNext"],
) {
  const [checking, setChecking] = useState(false);
  const busy = useRef(false);
  const current = useRef(step);
  useEffect(() => {
    current.current = step;
  }, [step]);

  const validateAndMove = (from: number) => {
    const fields = stepFields[from - 1] ?? [];
    const invalid = fields.map((field) => form.validateField(field).hasError).some(Boolean);
    if (invalid) {
      focusFirstError();
      return;
    }
    move(from + 1);
  };

  const next = () => {
    if (busy.current) return;
    const from = step;
    const check = beforeNext ? beforeNext(from) : true;
    if (typeof check === "boolean") {
      if (check) validateAndMove(from);
      return;
    }
    busy.current = true;
    // Um Voltar (ou outro passo) tocado durante a espera vale mais que este Continuar:
    // `moves` muda na hora do toque, antes de o passo novo aparecer
    const movesAtStart = moves.current;
    // O indicador só aparece se a espera demorar (sem piscar quando a busca já tinha respondido)
    const shown = window.setTimeout(() => setChecking(true), CHECKING_SHOWN_AFTER_MS);
    void check
      .then((ready) => {
        if (ready && current.current === from && moves.current === movesAtStart) validateAndMove(from);
      })
      .finally(() => {
        window.clearTimeout(shown);
        busy.current = false;
        setChecking(false);
      });
  };
  return { next, checking };
}

export function useFlow<T>({ form, total, reachable, stepFields, dirty, online, beforeNext }: FlowOptions<T>): Flow {
  const { step, direction, headingRef, goTo, exit, rewind } = useStepFlow(total, reachable);
  const [error, setError] = useState<string | null>(null);
  const { sent, submitting, send } = useSend(online, setError, rewind);
  const discard = useDiscard(dirty, exit);
  useChrome({ progress: { step: sent ? total : step, total }, onClose: sent ? exit : discard.request });

  // Quantas trocas de passo a pessoa pediu (o Continuar que esperava a busca confere)
  const moves = useRef(0);
  const move = (target: number) => {
    moves.current += 1;
    setError(null);
    goTo(target);
  };

  const { next, checking } = useNext(step, form, stepFields, move, moves, beforeNext);

  return {
    step,
    direction,
    headingRef,
    total,
    error,
    setError,
    move,
    next,
    checking,
    sent,
    submitting,
    send,
    discard: { open: discard.open, keep: discard.keep, leave: exit },
  };
}

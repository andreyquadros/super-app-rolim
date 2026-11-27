import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { formatCep, isCompleteCep, looksLikeCep, lookupCep, type CepResult } from "@/data/cep";
import { looksLikeAddress, stripCityAndCep } from "@/domain/addressText";
import { onlyDigits } from "@/domain/documents";
import type { PressHold } from "@/lib/pressHold";

export type CepFound = Extract<CepResult, { status: "found" }>;

export type CepView =
  | { kind: "idle" | "loading" | "general" | "filled" | "not-found" | "unavailable" }
  | { kind: "other-city"; city: string; uf: string };

/** `focused`: a pessoa ainda está no campo do CEP (aí segue para o próximo campo) */
type OnFound = (result: CepFound, focused: boolean) => void;
/** Endereço escrito no CEP: a rua segue para o Logradouro (o CEP do texto fica no campo) */
type OnText = (text: string) => void;

/** Pergunta ao ViaCEP uma vez por CEP; a consulta nova cancela a anterior. */
function useCepQuery(show: (result: CepResult) => void, setView: (view: CepView) => void) {
  const inFlight = useRef<AbortController | null>(null);
  const known = useRef(new Map<string, CepResult>());
  useEffect(() => () => inFlight.current?.abort(), []);

  const lookup = async (cep: string) => {
    const cached = known.current.get(cep);
    if (cached) return show(cached);
    const controller = new AbortController();
    inFlight.current = controller;
    setView({ kind: "loading" });
    try {
      const result = await lookupCep(cep, controller.signal);
      known.current.set(cep, result);
      if (!controller.signal.aborted) show(result);
    } catch {
      // Sem resposta do ViaCEP: segue pelo endereço (o CEP é só uma ajuda)
      if (!controller.signal.aborted) setView({ kind: "unavailable" });
    }
  };
  return { lookup, cancel: () => inFlight.current?.abort() };
}

function viewOf(result: CepResult): CepView {
  if (result.status === "not-found") return { kind: "not-found" };
  if (result.status === "other-city") return { kind: "other-city", city: result.city, uf: result.uf };
  return { kind: result.street ? "filled" : "general" };
}

/**
 * O que entrou no campo do CEP: só o CEP (a máscara o arruma); um endereço
 * ("Av. Curitiba, 4447 - Centro, 76940-000"), cujo CEP fica aqui e a rua vai
 * para o Logradouro; ou uma tecla errada ("7694O", "76940,"), que a máscara
 * tira sem apagar o que já foi digitado.
 */
function readCepInput(typed: string, current: string): { cep: string; address: boolean } {
  if (looksLikeCep(typed)) return { cep: typed, address: false };
  const found = stripCityAndCep(typed).ceps[0];
  if (!looksLikeAddress(typed)) return { cep: found ?? typed, address: false };
  return { cep: found ?? current, address: true };
}

/**
 * O campo do CEP: máscara, consulta com 8 dígitos e o que mostrar. Nunca
 * bloqueia: sem resposta, segue pelo endereço.
 */
export function useCepLookup(onFound: OnFound, onText: OnText, input: { current: HTMLInputElement | null }, hold: Pick<PressHold, "run">) {
  const [value, setValue] = useState("");
  const [view, setView] = useState<CepView>({ kind: "idle" });
  const found = useRef(onFound);
  const text = useRef(onText);
  useEffect(() => {
    found.current = onFound;
    text.current = onText;
  });

  // A resposta do ViaCEP que chega com o dedo no Salvar (ou em outro campo) espera o fim do
  // toque (lib/pressHold.ts): o erro do CEP é uma linha a mais, e o Salvar descia 23 px no meio do clique
  const showView = useCallback((next: CepView) => hold.run(() => setView(next)), [hold]);
  const show = useCallback(
    (result: CepResult) =>
      hold.run(() => {
        setView(viewOf(result));
        if (result.status === "found") found.current(result, document.activeElement === input.current);
      }),
    [input, hold],
  );
  const query = useCepQuery(show, showView);

  const change = (typed: string) => {
    const next = formatCep(typed);
    if (next === value) return;
    setValue(next);
    query.cancel();
    if (isCompleteCep(next)) void query.lookup(onlyDigits(next));
    else showView({ kind: "idle" });
  };

  const receive = (typed: string) => {
    const input = readCepInput(typed, value);
    if (input.address) text.current(typed);
    change(input.cep);
  };

  return {
    value,
    view,
    onChange: (event: ChangeEvent<HTMLInputElement>) => receive(event.currentTarget.value),
    /** CEP que veio de outro lugar (escrito no Logradouro): só entra com o campo vazio */
    offer: (cep: string) => {
      if (value === "") change(cep);
    },
  };
}

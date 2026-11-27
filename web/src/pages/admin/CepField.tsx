import { Loader, TextInput } from "@mantine/core";
import { useImperativeHandle, useRef, type KeyboardEvent, type Ref } from "react";
import { CITY_NAME } from "@/config/city";
import type { PressHold } from "@/lib/pressHold";
import classes from "./BuildingAddress.module.css";
import { useCepLookup, type CepFound, type CepView } from "./useCepLookup";

export type { CepFound } from "./useCepLookup";

const HINT: Record<CepView["kind"], string> = {
  idle: `Opcional: confere se o endereço é de ${CITY_NAME}.`,
  loading: "Consultando o CEP…",
  general: `CEP geral de ${CITY_NAME}: agora digite a rua e o número.`,
  filled: "Rua preenchida pelo CEP: confira e digite o número.",
  "not-found": `Opcional: confere se o endereço é de ${CITY_NAME}.`,
  "other-city": `Opcional: confere se o endereço é de ${CITY_NAME}.`,
  unavailable: "Não foi possível consultar o CEP agora. Continue pelo endereço.",
};

function errorOf(view: CepView): string | null {
  if (view.kind === "not-found") return "CEP não encontrado. Confira os números ou deixe em branco.";
  if (view.kind === "other-city") return `Este CEP é de ${view.city}${view.uf ? `/${view.uf}` : ""}. A unidade precisa ficar em ${CITY_NAME}.`;
  return null;
}

export interface CepFieldHandle {
  /** CEP achado no endereço escrito no Logradouro: entra só se o campo estiver vazio */
  offer: (cep: string) => void;
}

interface CepFieldProps {
  /** CEP da cidade; `focused` diz se a pessoa ainda está no campo do CEP */
  onFound: (result: CepFound, focused: boolean) => void;
  /** Endereço escrito ou colado no CEP (letras, vírgula, vários números): a rua vai para o Logradouro */
  onText: (text: string) => void;
  /** Enter com o CEP já conferido: segue para o campo que falta (com rua = Número) */
  onNext: (hasStreet: boolean) => void;
  /** O toque em andamento no formulário: a resposta do CEP espera o fim dele */
  hold: Pick<PressHold, "run">;
  ref?: Ref<CepFieldHandle>;
}

/**
 * CEP opcional (não é salvo: a cidade tem um CEP só). Com 8 dígitos, consulta
 * o ViaCEP; nunca impede de salvar.
 */
export function CepField({ onFound, onText, onNext, hold, ref }: CepFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const cep = useCepLookup(onFound, onText, inputRef, hold);
  useImperativeHandle(ref, () => ({ offer: cep.offer }), [cep.offer]);
  const { view } = cep;

  // Enter no CEP nunca envia o formulário (os erros em vermelho apareceriam antes da hora)
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (view.kind === "general" || view.kind === "filled") onNext(view.kind === "filled");
  };

  return (
    <TextInput
      ref={inputRef}
      classNames={{ wrapper: classes.cep }}
      label="CEP"
      description={HINT[view.kind]}
      // A dica muda com a consulta: o leitor de tela lê a nova
      descriptionProps={{ "aria-live": "polite" }}
      error={errorOf(view)}
      errorProps={{ role: "alert" }}
      // O erro do CEP é só um aviso: não impede de salvar (nem recebe o foco do Salvar)
      data-advisory
      placeholder="00000-000"
      inputMode="numeric"
      autoComplete="postal-code"
      // Sem maxLength: o navegador cortaria "76.940-000" colado antes da máscara (formatCep já limita a 8 dígitos)
      value={cep.value}
      onChange={cep.onChange}
      onKeyDown={onKeyDown}
      rightSection={view.kind === "loading" ? <Loader size="xs" aria-hidden /> : null}
      aria-busy={view.kind === "loading" || undefined}
    />
  );
}

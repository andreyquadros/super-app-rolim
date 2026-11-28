import type { UseFormReturnType } from "@mantine/form";
import { useRef } from "react";
import type { StreetQuery } from "@/data/geocoding";
import { distanceMeters, type LatLng } from "@/domain/geo";
import type { GeolocationFix } from "@/hooks/useGeolocation";
import { GPS_ACCURACY_WARN_METERS, isPreciseFix } from "@/pages/admin/addressLocator";
import { gpsFill, type AddressFields } from "@/pages/admin/buildingFormModel";
import { gpsProblem } from "@/pages/admin/mapStatusText";
import { useAddressLocator, type AddressLocator } from "@/pages/admin/useAddressLocator";
import type { IssueFormValues } from "./issueForm";

type IssueForm = UseFormReturnType<IssueFormValues>;
type AddressPath = keyof AddressFields;

const ADDRESS_PATHS: readonly AddressPath[] = ["streetType", "streetName", "number", "neighborhood"];

export interface IssueLocator extends AddressLocator {
  /** A pessoa escolheu o Tipo: o mapa não o troca mais */
  chooseType: () => void;
  /** O que procurar no mapa com os campos de agora */
  query: () => StreetQuery;
  /** Toque, arraste, Enter ou "Marcar o centro": o marcador fica e o endereço do ponto completa os campos */
  pick: (point: LatLng) => void;
  /** Ponto do aparelho; devolve o aviso quando ele não serve (fora da cidade, impreciso demais) */
  onGpsFix: (fix: GeolocationFix) => string | null;
}

const queryOf = ({ streetType, streetName, number }: IssueFormValues): StreetQuery => ({ streetType, streetName, number });

/**
 * O endereço do ponto marcado completa os campos vazios e os que ele mesmo
 * preencheu antes (outro toque, outro lugar), nunca o que a pessoa digitou.
 * Resposta que chega depois de o marcador ir para longe é de outro lugar.
 */
function useMapAddress(form: IssueForm, locator: AddressLocator) {
  const filledByMap = useRef<Partial<Record<AddressPath, string>>>({});
  return async (point: LatLng, fromGps: boolean) => {
    const found = await locator.reverse(point);
    if (!found) return;
    locator.hold.run(() => {
      const values = form.getValues();
      if (!values.point || distanceMeters(values.point, point) > GPS_ACCURACY_WARN_METERS) return;
      // O que o mapa preencheu antes conta como vazio
      const view = Object.fromEntries(
        ADDRESS_PATHS.map((path) => [path, values[path] === filledByMap.current[path] && path !== "streetType" ? "" : values[path]]),
      ) as unknown as AddressFields;
      const changes: Partial<AddressFields> = gpsFill(view, found);
      // O número e o bairro que o mapa pôs para o ponto de antes não servem para este: saem
      for (const path of ["number", "neighborhood"] as const) {
        if (changes[path] === undefined && values[path] !== "" && values[path] === filledByMap.current[path]) changes[path] = "";
      }
      const paths = (Object.keys(changes) as AddressPath[]).filter((path) => changes[path] !== values[path]);
      if (paths.length === 0) return;
      paths.forEach((path) => {
        const value = changes[path] ?? "";
        filledByMap.current[path] = value;
        form.setFieldValue(path, value);
      });
      if (fromGps) locator.filledByGps();
      // A rua veio do próprio ponto: sair do campo não precisa procurar de novo
      if (changes.streetName) locator.markSearched(queryOf(form.getValues()));
    });
  };
}

/**
 * O marcador do problema na rua segue o endereço digitado, o GPS ou o toque,
 * com as mesmas regras do cadastro de unidade (useAddressLocator). Fica na
 * página, não no passo: o Continuar espera a busca, e o que aconteceu com o
 * marcador continua lá quando a pessoa volta do passo seguinte.
 */
export function useIssueLocator(form: IssueForm): IssueLocator {
  const typeChosen = useRef(false);
  const locator = useAddressLocator({
    hasSavedPoint: false,
    initial: { streetType: "Rua", streetName: "", number: "" },
    access: {
      getPoint: () => form.getValues().point,
      setPoint: (point) => form.setFieldValue("point", point),
      adoptStreetType: (type) => {
        if (typeChosen.current) return false;
        form.setFieldValue("streetType", type);
        return true;
      },
    },
  });
  const fillFrom = useMapAddress(form, locator);
  return {
    ...locator,
    chooseType: () => {
      typeChosen.current = true;
    },
    query: () => queryOf(form.getValues()),
    pick: (point) => {
      locator.placeByHand(point);
      void fillFrom(point, false);
    },
    onGpsFix: ({ point, accuracy }) => {
      const problem = gpsProblem(point, accuracy);
      if (problem) return problem;
      locator.placeByGps(point, accuracy);
      if (isPreciseFix(accuracy)) void fillFrom(point, true);
      return null;
    },
  };
}

import type { UseFormReturnType } from "@mantine/form";
import { useRef } from "react";
import type { StreetQuery } from "@/data/geocoding";
import { distanceMeters, type LatLng } from "@/domain/geo";
import type { GeolocationFix } from "@/hooks/useGeolocation";
import { GPS_ACCURACY_WARN_METERS, isPreciseFix, streetKeyOf } from "@/pages/admin/addressLocator";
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
  /** Ela saiu do Logradouro: se trocou a rua que o mapa pôs, o número que veio com ela sai */
  streetLeft: () => void;
}

const queryOf = ({ streetType, streetName, number }: IssueFormValues): StreetQuery => ({ streetType, streetName, number });

/** Os campos que o endereço do ponto de antes deixou e que não servem para o ponto novo */
const STALE_PATHS = ["streetName", "number", "neighborhood"] as const;
/** Sem resposta para o ponto novo, o endereço do ponto de antes ainda vale se ele está a menos disso */
const SAME_PLACE_METERS = 30;

/**
 * O endereço do ponto marcado completa os campos vazios e os que ele mesmo
 * preencheu antes (outro toque, outro lugar), nunca o que a pessoa digitou. O
 * que veio do ponto de antes e o ponto novo não traz sai; se a resposta
 * falhou (sem internet), sai só quando o ponto novo é longe do de antes.
 * Resposta de um ponto já trocado por outro (toque ou arraste seguido) não
 * conta, nem a que chega com o marcador longe. A rua do ponto fica guardada
 * no localizador: buscar essa mesma rua depois (ela completou o número) não
 * oferece levar o marcador para o meio dela.
 */
function useMapAddress(form: IssueForm, locator: AddressLocator, filledByMap: { current: Partial<Record<AddressPath, string>> }) {
  // De que ponto veio o que o mapa preencheu
  const filledFrom = useRef<LatLng | null>(null);
  const latest = useRef(0);
  const stillFromMap = (values: IssueFormValues, path: AddressPath) => values[path] !== "" && values[path] === filledByMap.current[path];
  return async (point: LatLng, fromGps: boolean) => {
    const asked = ++latest.current;
    const found = await locator.reverse(point);
    if (asked !== latest.current) return;
    locator.hold.run(() => {
      const values = form.getValues();
      if (!values.point || distanceMeters(values.point, point) > GPS_ACCURACY_WARN_METERS) return;
      const nearPrevious = filledFrom.current !== null && distanceMeters(filledFrom.current, point) <= SAME_PLACE_METERS;
      if (!found && nearPrevious) return;
      const reply = found ?? {};
      // O que o mapa preencheu antes conta como vazio
      const view = Object.fromEntries(
        ADDRESS_PATHS.map((path) => [path, path !== "streetType" && stillFromMap(values, path) ? "" : values[path]]),
      ) as unknown as AddressFields;
      const changes: Partial<AddressFields> = gpsFill(view, reply);
      for (const path of STALE_PATHS) {
        if (changes[path] === undefined && stillFromMap(values, path)) changes[path] = "";
      }
      const paths = (Object.keys(changes) as AddressPath[]).filter((path) => changes[path] !== values[path]);
      paths.forEach((path) => {
        const value = changes[path] ?? "";
        filledByMap.current[path] = value;
        form.setFieldValue(path, value);
      });
      if (paths.length > 0) filledFrom.current = point;
      const pinStreet = reply.streetName ? streetKeyOf(reply.streetType ?? "Rua", reply.streetName) : null;
      // "Endereço preenchido pelo mapa" só quando algo entrou (e não quando só saiu)
      const filled = paths.some((path) => (changes[path] ?? "") !== "");
      if (fromGps && filled) locator.filledByGps(pinStreet);
      else locator.pinOnStreet(pinStreet);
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
  const filledByMap = useRef<Partial<Record<AddressPath, string>>>({});
  const fillFrom = useMapAddress(form, locator, filledByMap);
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
    streetLeft: () => {
      const { streetName, number } = form.getValues();
      const fromMap = filledByMap.current;
      // O "1200" era da Norte Sul que o GPS achou, não da Curitiba que ela digitou
      if (fromMap.streetName !== undefined && streetName !== fromMap.streetName && number !== "" && number === fromMap.number) {
        form.setFieldValue("number", "");
        fromMap.number = "";
      }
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

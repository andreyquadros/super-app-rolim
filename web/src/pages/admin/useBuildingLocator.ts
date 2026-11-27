import type { UseFormReturnType } from "@mantine/form";
import { useRef } from "react";
import type { AddressStart, BuildingValues } from "./buildingFormModel";
import { useAddressLocator, type AddressLocator } from "./useAddressLocator";

export interface BuildingLocator extends AddressLocator {
  /** A pessoa escolheu (ou digitou) o Tipo: o mapa não o troca mais */
  chooseType: () => void;
}

/**
 * O localizador ligado ao formulário da unidade. Fica no formulário (e não
 * só nos campos do endereço) porque o Salvar espera a busca em andamento.
 */
export function useBuildingLocator(form: UseFormReturnType<BuildingValues>, start: AddressStart, hasSavedPoint: boolean): BuildingLocator {
  // Na edição o Tipo veio do cadastro: conta como escolhido
  const typeChosen = useRef(start.saved !== null);
  const locator = useAddressLocator({
    hasSavedPoint,
    initial: start.fields,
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
  return {
    ...locator,
    chooseType: () => {
      typeChosen.current = true;
    },
  };
}

import { Autocomplete, Select, TextInput } from "@mantine/core";
import type { UseFormReturnType } from "@mantine/form";
import { IconInfoCircle } from "@tabler/icons-react";
import { NEIGHBORHOODS } from "@/config/city";
import { composeAddressLine, MAX_NUMBER_LENGTH } from "@/domain/addressLine";
import { STREET_TYPES } from "@/domain/catalog";
import classes from "./BuildingAddress.module.css";
import { addressUntouched, type AddressStart, type BuildingValues } from "./buildingFormModel";
import { CepField } from "./CepField";
import { UnitMapField } from "./UnitMapField";
import { useAddressFields } from "./useAddressFields";
import type { BuildingLocator } from "./useBuildingLocator";

function LegacyNote({ saved, next }: { saved: string; next: string | null }) {
  return (
    <p className={classes.note}>
      <IconInfoCircle size={18} aria-hidden />
      <span>
        Endereço cadastrado: “{saved}”.{" "}
        {next === null ? "Ele continua igual se você não mexer nos campos acima." : `Ao salvar, passa a ser “${next}”.`}
      </span>
    </p>
  );
}

interface BuildingAddressProps {
  form: UseFormReturnType<BuildingValues>;
  start: AddressStart;
  locator: BuildingLocator;
}

/** Endereço em campos (CEP → rua → número e bairro) e o mapa que o acompanha. */
export function BuildingAddress({ form, start, locator }: BuildingAddressProps) {
  const fields = useAddressFields(form, start, locator);
  const values = form.values;
  return (
    <>
      <fieldset className={classes.fieldset}>
        <legend className={`${classes.groupTitle} ${classes.legend}`}>Endereço</legend>
        <CepField ref={fields.cep} onFound={fields.onCepFound} onText={fields.onCepText} onNext={fields.goOn} hold={locator.hold} />
        <div className={classes.row}>
          <div data-narrow>
            <Select label="Tipo" data={[...STREET_TYPES]} allowDeselect={false} size="md" {...fields.fieldProps("streetType")} />
          </div>
          <TextInput ref={fields.streetRef} label="Logradouro" placeholder="Ex.: Norte Sul" maxLength={160} {...fields.fieldProps("streetName")} />
        </div>
        <div className={classes.row}>
          <div data-narrow>
            <TextInput ref={fields.numberRef} label="Número" placeholder="S/N" maxLength={MAX_NUMBER_LENGTH} {...fields.fieldProps("number")} />
          </div>
          <Autocomplete label="Bairro" data={[...NEIGHBORHOODS]} limit={8} size="md" maxLength={120} {...fields.fieldProps("neighborhood")} />
        </div>
        {start.legacy && start.saved && (
          <LegacyNote saved={start.saved} next={addressUntouched(start, values) ? null : composeAddressLine(values)} />
        )}
      </fieldset>
      <UnitMapField point={values.point} locator={locator} onPick={fields.onPick} onGpsFix={fields.onGpsFix} error={form.errors.point} />
    </>
  );
}

import { Textarea, TextInput } from "@mantine/core";
import type { UseFormReturnType } from "@mantine/form";
import { PhotoPicker } from "@/components/PhotoPicker";
import type { PublicUnits } from "@/hooks/usePublicUnits";
import flow from "./flow/flow.module.css";
import type { IssueFormValues } from "./issueForm";
import { UnitField } from "./UnitField";

interface DetailsStepProps {
  form: UseFormReturnType<IssueFormValues>;
  photo: Blob | null;
  onPhotoChange: (photo: Blob | null) => void;
  onError: (message: string) => void;
  online: boolean;
  units: PublicUnits;
  /** A secretaria à vista veio do tipo do problema */
  unitSuggested: boolean;
  /** A pessoa escolheu (ou apagou) a secretaria */
  onUnitChange: (id: string | null) => void;
}

/** Passo 3: resumo, descrição, foto e secretaria (as duas últimas opcionais). */
export function DetailsStep({ form, photo, onPhotoChange, onError, online, units, unitSuggested, onUnitChange }: DetailsStepProps) {
  return (
    <div className={flow.fields}>
      <TextInput
        label="Resumo do problema"
        description="Em poucas palavras, como um título."
        placeholder="Ex.: Poste apagado"
        maxLength={120}
        size="lg"
        {...form.getInputProps("title")}
      />
      <Textarea
        label="O que está acontecendo?"
        description="Conte desde quando acontece e qualquer detalhe que ajude a equipe."
        autosize
        minRows={4}
        maxLength={2000}
        size="lg"
        {...form.getInputProps("description")}
      />
      <PhotoPicker value={photo} onChange={onPhotoChange} onError={onError} offline={!online} />
      <UnitField value={form.values.buildingId} onChange={onUnitChange} units={units} suggested={unitSuggested} offline={!online} />
    </div>
  );
}

import { ActionIcon, Button, Group, Loader, MultiSelect, SegmentedControl, Select, Stack, Switch, Text, TextInput } from "@mantine/core";
import type { UseFormReturnType } from "@mantine/form";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { useRef, type MouseEvent, type PointerEvent } from "react";
import { formatPhone } from "@/domain/documents";
import { DUTY_COPY, isDutyType } from "@/domain/duty";
import { ROLE_LABEL } from "@/domain/roles";
import type { Building, BuildingType, PhoneType, StaffMember } from "@/domain/types";
import { usePressHold } from "@/hooks/usePressHold";
import { BuildingAddress } from "./BuildingAddress";
import type { BuildingValues } from "./buildingFormModel";
import { MAX_PHONES, NAME_MAX_LENGTH, OPENING_HOURS_MAX_LENGTH } from "./buildingRules";
import { useBuildingForm, useSaveBuilding } from "./useBuildingForm";
import { useBuildingLocator } from "./useBuildingLocator";

type Form = UseFormReturnType<BuildingValues>;

const PHONE_TYPES: Array<{ value: PhoneType; label: string }> = [
  { value: "LANDLINE", label: "Fixo" },
  { value: "MOBILE", label: "Celular" },
  { value: "WHATSAPP", label: "WhatsApp" },
];

function BuildingPhones({ form }: { form: Form }) {
  return (
    <Stack gap="xs">
      <Text size="sm" fw={500}>
        Telefones
      </Text>
      {form.values.phones.map((_, index) => (
        <Group key={index} gap="xs" wrap="nowrap" align="flex-start">
          <Select w={130} data={PHONE_TYPES} allowDeselect={false} {...form.getInputProps(`phones.${index}.type`)} />
          <TextInput
            style={{ flex: 1 }}
            type="tel"
            {...form.getInputProps(`phones.${index}.number`)}
            onChange={(e) => form.setFieldValue(`phones.${index}.number`, formatPhone(e.currentTarget.value))}
          />
          <ActionIcon size="lg" color="gray" mt={4} onClick={() => form.removeListItem("phones", index)} aria-label="Remover telefone">
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      ))}
      {form.errors.phones && (
        <Text size="sm" c="red" role="alert">
          {form.errors.phones}
        </Text>
      )}
      {form.values.phones.length < MAX_PHONES && (
        <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} onClick={() => form.insertListItem("phones", { type: "LANDLINE", number: "" })} style={{ alignSelf: "flex-start" }}>
          Adicionar telefone
        </Button>
      )}
    </Stack>
  );
}

/** Farmácia e funerária: quem cuida do plantão e as chaves "aberta" e "de plantão". */
function DutyFields({ form, dutyManagers, openLabel }: { form: Form; dutyManagers: StaffMember[]; openLabel: string }) {
  // Ligar o plantão também liga "aberta" (mesma regra do "Meus plantões")
  const setOnDuty = (checked: boolean) => form.setValues({ isOnDuty: checked, ...(checked ? { isOpen: true } : {}) });
  return (
    <>
      <MultiSelect
        label="Responsáveis pelo plantão"
        description={`Pessoas ativas com o acesso “${ROLE_LABEL.DUTY_MANAGER}”. Elas ligam e desligam “${openLabel}” e “De plantão” pelo celular.`}
        placeholder={dutyManagers.length > 0 ? "Escolha uma ou mais pessoas" : undefined}
        data={dutyManagers.map((s) => ({ value: s.id, label: `${s.fullName} (${s.email})` }))}
        nothingFoundMessage="Ninguém encontrado"
        searchable
        {...form.getInputProps("ownerIds")}
      />
      {dutyManagers.length === 0 && (
        <Text size="sm" c="barro.8">
          Ainda não há ninguém com esse acesso. Dê o acesso em “Equipe e acessos” e volte aqui.
        </Text>
      )}
      <Group>
        <Switch label={openLabel} {...form.getInputProps("isOpen", { type: "checkbox" })} />
        <Switch label="De plantão" color="ipe.6" checked={form.values.isOnDuty} onChange={(e) => setOnDuty(e.currentTarget.checked)} />
      </Group>
    </>
  );
}

interface FormActionsProps {
  busy: boolean;
  onCancel: () => void;
  /** O toque no Salvar, antes de o campo do endereço sair de foco: o marcador que a pessoa via */
  onSavePress: (event: PointerEvent<HTMLButtonElement>) => void;
  /** O clique no Salvar (o segundo de um duplo clique não envia) */
  onSaveClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

function FormActions({ busy, onCancel, onSavePress, onSaveClick }: FormActionsProps) {
  return (
    <Group justify="flex-end">
      <Button variant="default" onClick={onCancel}>
        Cancelar
      </Button>
      <Button
        type="submit"
        onPointerDown={onSavePress}
        onClick={onSaveClick}
        aria-busy={busy || undefined}
        leftSection={busy ? <Loader size={16} color="var(--button-color)" aria-hidden /> : undefined}
      >
        Salvar
      </Button>
    </Group>
  );
}

interface BuildingFormProps {
  building: Building | null;
  dutyManagers: StaffMember[];
  /** Tipo sugerido ao criar (aba aberta no painel) */
  defaultType?: BuildingType;
  onDone: () => void;
}

export function BuildingForm({ building, dutyManagers, defaultType = "PUBLIC", onDone }: BuildingFormProps) {
  const { form, start } = useBuildingForm(building, defaultType);
  const locator = useBuildingLocator(form, start, building !== null);
  const formRef = useRef<HTMLFormElement>(null);
  // Resposta da busca que chega com o dedo no Salvar ou no mapa espera o fim do toque
  usePressHold(formRef, locator.hold);
  const { busy, submit, pressSave, clickSave } = useSaveBuilding({ form, start, buildingId: building?.id ?? null, locator, onDone, formRef });
  const { type } = form.values;
  const isDuty = isDutyType(type);
  const placeholder = type === "FUNERAL" ? "Funerária…" : isDuty ? "Farmácia…" : "UBS Centro, Escola…";

  return (
    <form ref={formRef} onSubmit={(event) => void submit(event)} noValidate>
      <Stack>
        <Text size="sm" fw={500} mb={-8} id="tipo-cadastro">
          Tipo
        </Text>
        <SegmentedControl
          aria-labelledby="tipo-cadastro"
          value={type}
          onChange={(v) => form.setFieldValue("type", v as BuildingType)}
          data={[
            { value: "PUBLIC", label: "Unidade pública" },
            { value: "PHARMACY", label: "Farmácia" },
            { value: "FUNERAL", label: "Funerária" },
          ]}
        />
        <TextInput label="Nome" placeholder={placeholder} maxLength={NAME_MAX_LENGTH} {...form.getInputProps("name")} />
        <BuildingAddress form={form} start={start} locator={locator} />
        <TextInput
          label="Horário de funcionamento"
          placeholder={isDuty ? "Ex.: Atendimento 24 horas" : "Ex.: Seg a sex, 7h às 19h"}
          maxLength={OPENING_HOURS_MAX_LENGTH}
          {...form.getInputProps("openingHours")}
        />
        <BuildingPhones form={form} />
        {isDutyType(type) && <DutyFields form={form} dutyManagers={dutyManagers} openLabel={DUTY_COPY[type].openLabel} />}
        <Switch label="Ativa (aparece no app)" {...form.getInputProps("active", { type: "checkbox" })} />
        <FormActions busy={busy} onCancel={onDone} onSavePress={pressSave} onSaveClick={clickSave} />
      </Stack>
    </form>
  );
}

import { Alert, Button, Drawer, Group, SegmentedControl, Stack } from "@mantine/core";
import { IconBuildingCommunity, IconPlus } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { isDutyType } from "@/domain/duty";
import type { Building, BuildingType, StaffMember } from "@/domain/types";
import { useBuildings, useStaffList } from "@/hooks/useAdminData";
import classes from "./admin.module.css";
import { BuildingForm } from "./BuildingForm";
import { BuildingsTable } from "./BuildingsTable";
import { useFitsWidth } from "./useFitsWidth";

/** Largura das três abas lado a lado (325 px no texto padrão); abaixo disso, uma sob a outra. */
const TABS_MIN_REM = 20.5;

const TABS: Array<{ value: BuildingType; label: string }> = [
  { value: "PUBLIC", label: "Unidades públicas" },
  { value: "PHARMACY", label: "Farmácias" },
  { value: "FUNERAL", label: "Funerárias" },
];

const NEW_LABEL: Record<BuildingType, string> = {
  PUBLIC: "Nova unidade",
  PHARMACY: "Nova farmácia",
  FUNERAL: "Nova funerária",
};

const EMPTY: Record<BuildingType, { title: string; description: string }> = {
  PUBLIC: { title: "Nenhuma unidade pública", description: "Cadastre as unidades para liberar a ouvidoria e os comunicados." },
  PHARMACY: { title: "Nenhuma farmácia", description: "Cadastre as farmácias e escolha quem atualiza o plantão de cada uma." },
  FUNERAL: { title: "Nenhuma funerária", description: "Cadastre as funerárias e escolha quem atualiza o plantão de cada uma." },
};

function isBuildingType(value: string): value is BuildingType {
  return value === "PUBLIC" || isDutyType(value);
}

type Editing = Building | "new" | null;

/**
 * Título da gaveta. Fechando, ela ainda desliza por um instante: fica o último
 * título ("Nova unidade" não vira "Editar cadastro" no meio da saída).
 */
function useDrawerTitle(editing: Editing, type: BuildingType): string {
  const open = editing === null ? null : editing === "new" ? NEW_LABEL[type] : "Editar cadastro";
  const [last, setLast] = useState(open ?? "");
  if (open !== null && open !== last) setLast(open);
  return open ?? last;
}

interface BuildingDrawerProps {
  editing: Editing;
  /** Aba aberta: o tipo sugerido ao criar */
  type: BuildingType;
  dutyManagers: StaffMember[];
  onClose: () => void;
}

/** A gaveta do cadastro (nova unidade ou edição). */
function BuildingDrawer({ editing, type, dutyManagers, onClose }: BuildingDrawerProps) {
  const title = useDrawerTitle(editing, type);
  return (
    <Drawer opened={editing !== null} onClose={onClose} position="right" size="lg" title={title}>
      {editing !== null && (
        <BuildingForm
          key={editing === "new" ? "new" : editing.id}
          building={editing === "new" ? null : editing}
          dutyManagers={dutyManagers}
          defaultType={type}
          onDone={onClose}
        />
      )}
    </Drawer>
  );
}

export default function BuildingsAdminPage() {
  const [type, setType] = useState<BuildingType>("PUBLIC");
  const { data, loading, error } = useBuildings(type);
  const staff = useStaffList();
  const [editing, setEditing] = useState<Editing>(null);
  const dutyManagers = useMemo(() => (staff.data ?? []).filter((s) => s.active && s.roles.includes("DUTY_MANAGER")), [staff.data]);
  const buildings = data ?? [];
  const { ref: barRef, fits: tabsInline } = useFitsWidth<HTMLDivElement>(TABS_MIN_REM);

  return (
    <Stack gap="md">
      <PageHeader
        eyebrow="Cadastros"
        title="Unidades e plantões"
        description="Unidades públicas recebem a ouvidoria e enviam comunicados; farmácias e funerárias aparecem nas listas de plantão."
      />
      <Group ref={barRef} justify="space-between" gap="sm">
        <SegmentedControl
          value={type}
          onChange={(v) => isBuildingType(v) && setType(v)}
          data={TABS}
          aria-label="Tipo de cadastro"
          orientation={tabsInline ? "horizontal" : "vertical"}
          fullWidth={!tabsInline}
          w={tabsInline ? undefined : "100%"}
        />
        <Button leftSection={<IconPlus size={18} aria-hidden />} onClick={() => setEditing("new")}>
          {NEW_LABEL[type]}
        </Button>
      </Group>
      {(error || staff.error) && <Alert color="barro">{error ?? staff.error}</Alert>}
      {loading ? (
        <div className={`${classes.tableSkeleton} shimmer`} aria-busy="true" aria-label="Carregando cadastros" />
      ) : buildings.length === 0 ? (
        <EmptyState icon={<IconBuildingCommunity size={28} />} title={EMPTY[type].title} description={EMPTY[type].description} />
      ) : (
        <BuildingsTable type={type} buildings={buildings} dutyManagers={dutyManagers} onEdit={setEditing} />
      )}

      <BuildingDrawer editing={editing} type={type} dutyManagers={dutyManagers} onClose={() => setEditing(null)} />
    </Stack>
  );
}

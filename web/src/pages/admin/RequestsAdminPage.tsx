import { Alert, Group, SegmentedControl, Select, Skeleton, Stack, Table, Text, TextInput } from "@mantine/core";
import { IconInbox, IconSearch } from "@tabler/icons-react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { useAuth } from "@/auth/AuthContext";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { RequestCard, requestSubtitle } from "@/components/RequestCard";
import { StatusBadge } from "@/components/StatusBadge";
import { categoryOf, ISSUE_CATEGORIES, OMBUDSMAN_TYPES, ombudsmanTypeOf } from "@/domain/catalog";
import { formatDate, relativeTime } from "@/domain/format";
import { isMineToHandle } from "@/domain/handling";
import { isOpenStatus, REQUEST_STATUSES, STATUS_META } from "@/domain/status";
import type { Building, CitizenRequest, RequestKind } from "@/domain/types";
import { unitOptions } from "@/domain/units";
import { useAdminRequests, useBuildings } from "@/hooks/useAdminData";
import classes from "./admin.module.css";
import { ReviewDrawer } from "./ReviewDrawer";
import { useFitsWidth } from "./useFitsWidth";

const COPY: Record<RequestKind, { title: string; eyebrow: string }> = {
  issues: { title: "Zeladoria", eyebrow: "Atendimento" },
  ombudsman: { title: "Ouvidoria", eyebrow: "Atendimento" },
};

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function matches(request: CitizenRequest, term: string): boolean {
  if (!term) return true;
  const units = request.kind === "ombudsman" ? [request.buildingName, request.placeName ?? ""] : [request.buildingName ?? ""];
  const haystack = [request.protocol, request.title, request.citizenName, requestSubtitle(request), ...units].join(" ");
  return normalize(haystack).includes(normalize(term));
}

function typeLabel(request: CitizenRequest): string {
  return request.kind === "issues" ? categoryOf(request.category).label : ombudsmanTypeOf(request.type).label;
}

/** "Que eu atendo", "Sem secretaria" ou uma unidade (o id dela). */
type UnitFilter = "all" | "mine" | "none" | (string & {});

/** O servidor abre a zeladoria nos pedidos que ele atende; o administrador, em todos. */
function defaultUnitFilter(kind: RequestKind, scope: string[] | null): UnitFilter {
  return kind === "issues" && scope !== null ? "mine" : "all";
}

function matchesUnit(request: CitizenRequest, filter: UnitFilter, scope: string[] | null): boolean {
  if (filter === "all") return true;
  if (filter === "mine") return isMineToHandle(request, scope);
  if (filter === "none") return !request.buildingId;
  return request.buildingId === filter;
}

function filterOptions(kind: RequestKind, scope: string[] | null, units: readonly Building[]) {
  const visible = kind === "ombudsman" && scope !== null ? units.filter((b) => scope.includes(b.id)) : units;
  return [
    { value: "all", label: kind === "issues" ? "Todas as secretarias" : "Todas as unidades" },
    ...(kind === "issues" && scope !== null ? [{ value: "mine", label: "Que eu atendo" }] : []),
    ...(kind === "issues" ? [{ value: "none", label: "Sem secretaria" }] : []),
    ...unitOptions(visible),
  ];
}

/** Os valores que o filtro aceita (as opções, com as dos grupos) */
function filterValues(options: ReturnType<typeof filterOptions>): string[] {
  return options.flatMap((option) => ("group" in option ? option.items.map((item) => item.value) : [option.value]));
}

/** Largura que a tabela pede (760 px no texto padrão); abaixo disso, cartões. */
const TABLE_MIN_REM = 47.5;

interface RequestsTableProps {
  kind: RequestKind;
  items: CitizenRequest[];
  onOpen: (id: string) => void;
}

function RequestsTable({ kind, items, onOpen }: RequestsTableProps) {
  return (
    <div className={`${classes.tableCard} ${classes.tableScroll}`}>
      <Table verticalSpacing="sm" highlightOnHover={false}>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Protocolo</Table.Th>
            <Table.Th>Solicitação</Table.Th>
            <Table.Th>{kind === "issues" ? "Bairro" : "Unidade"}</Table.Th>
            <Table.Th>Aberta</Table.Th>
            <Table.Th>Situação</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {items.map((r) => (
            <Table.Tr key={r.id} className={classes.row} onClick={() => onOpen(r.id)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen(r.id)}>
              <Table.Td>
                <Text size="sm" className={`protocol ${classes.nowrap}`}>
                  {r.protocol}
                </Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm" fw={600}>
                  {r.title}
                </Text>
                <Text size="xs" c="dimmed">
                  {typeLabel(r)}
                  {r.kind === "issues" && ` · ${r.buildingName ?? "Sem secretaria"}`} · {r.citizenName}
                </Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm">{r.kind === "issues" ? r.address.neighborhood : r.buildingName}</Text>
              </Table.Td>
              <Table.Td>
                <Text size="sm" className={classes.nowrap} title={formatDate(r.createdAt)}>
                  {relativeTime(r.createdAt)}
                </Text>
              </Table.Td>
              <Table.Td>
                <StatusBadge status={r.status} />
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </div>
  );
}

export default function RequestsAdminPage({ kind }: { kind: RequestKind }) {
  const { buildingScope } = useAuth();
  const { data, loading, error } = useAdminRequests(kind);
  const [params, setParams] = useSearchParams();
  const { ref: listRef, fits: wide } = useFitsWidth<HTMLDivElement>(TABLE_MIN_REM);

  const scope = params.get("situacao") ?? "open";
  const type = params.get("tipo");
  const term = params.get("q") ?? "";
  const selectedId = params.get("id");
  const { data: units, loading: unitsLoading } = useBuildings("PUBLIC");
  const unitChoices = filterOptions(kind, buildingScope, (units ?? []).filter((b) => b.active));
  // ?secretaria de uma unidade que saiu da lista (ou digitado errado): volta ao padrão, sem lista vazia
  const asked = params.get("secretaria");
  const unit: UnitFilter =
    asked && (unitsLoading || filterValues(unitChoices).includes(asked)) ? asked : defaultUnitFilter(kind, buildingScope);

  const update = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const items = useMemo(
    () =>
      (data ?? []).filter((r) => {
        if (scope === "open" && !isOpenStatus(r.status)) return false;
        if (scope !== "open" && scope !== "all" && r.status !== scope) return false;
        if (type && (r.kind === "issues" ? r.category : r.type) !== type) return false;
        if (!matchesUnit(r, unit, buildingScope)) return false;
        return matches(r, term);
      }),
    [data, scope, type, term, unit, buildingScope],
  );
  const selected = (data ?? []).find((r) => r.id === selectedId) ?? null;
  const typeOptions = (kind === "issues" ? ISSUE_CATEGORIES : OMBUDSMAN_TYPES).map((t) => ({ value: t.value, label: t.label }));

  return (
    <Stack gap="md">
      <PageHeader eyebrow={COPY[kind].eyebrow} title={COPY[kind].title} description={`${items.length} de ${data?.length ?? 0} solicitações`} />
      {kind === "ombudsman" && buildingScope !== null && buildingScope.length === 0 && (
        <Alert color="ipe">Nenhuma unidade foi atribuída ao seu acesso. Peça ao administrador para vincular as unidades que você atende.</Alert>
      )}
      <Group gap="sm" align="flex-end" wrap="wrap">
        <SegmentedControl
          value={["open", "all"].includes(scope) ? scope : "custom"}
          onChange={(v) => update("situacao", v === "custom" ? "RECEIVED" : v)}
          data={[
            { value: "open", label: "Em aberto" },
            { value: "all", label: "Todas" },
            { value: "custom", label: "Por situação" },
          ]}
        />
        {!["open", "all"].includes(scope) && (
          <Select
            aria-label="Situação"
            w={180}
            value={scope}
            onChange={(v) => update("situacao", v)}
            data={REQUEST_STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label }))}
            allowDeselect={false}
          />
        )}
        <Select placeholder="Todos os tipos" w={220} clearable value={type} onChange={(v) => update("tipo", v)} data={typeOptions} />
        <Select
          aria-label={kind === "issues" ? "Secretaria" : "Unidade"}
          w={240}
          searchable
          allowDeselect={false}
          value={unit}
          onChange={(v) => update("secretaria", v === defaultUnitFilter(kind, buildingScope) ? null : v)}
          data={unitChoices}
        />
        <TextInput
          placeholder="Protocolo, título, nome ou bairro"
          leftSection={<IconSearch size={16} />}
          value={term}
          onChange={(e) => update("q", e.currentTarget.value)}
          style={{ flex: 1, minWidth: 220 }}
        />
      </Group>
      {error && <Alert color="barro">{error}</Alert>}

      <div ref={listRef}>
        {loading ? (
          <Skeleton h={320} radius="lg" />
        ) : items.length === 0 ? (
          <EmptyState icon={<IconInbox size={28} />} title="Nada por aqui" description="Ajuste os filtros para ver outras solicitações." />
        ) : wide ? (
          <RequestsTable kind={kind} items={items} onOpen={(id) => update("id", id)} />
        ) : (
          <ul className={classes.cardGrid}>
            {items.map((r) => (
              <li key={r.id} className={classes.cardCell}>
                <RequestCard request={r} onClick={() => update("id", r.id)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <ReviewDrawer request={selected} onClose={() => update("id", null)} />
    </Stack>
  );
}

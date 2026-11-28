import { Button, Paper, Select, Stack, Text, Textarea, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowForwardUp } from "@tabler/icons-react";
import { useRef, useState } from "react";
import { useAuth } from "@/auth/AuthContext";
import { FORWARD_REASON_MAX, forwardRequest } from "@/data/requests";
import { formatDateTime } from "@/domain/format";
import { canHandle } from "@/domain/handling";
import { isOpenStatus } from "@/domain/status";
import type { CitizenRequest, RequestKind } from "@/domain/types";
import { unitOptions } from "@/domain/units";
import { useBuildings } from "@/hooks/useAdminData";
import { errorMessage } from "@/lib/errors";

const COPY: Record<RequestKind, { word: string; sent: string; by: string; none: string }> = {
  issues: { word: "Secretaria", sent: "Pedido encaminhado para", by: "Encaminhado por", none: "Nenhuma secretaria ou unidade com esse nome" },
  ombudsman: { word: "Unidade", sent: "Manifestação encaminhada para", by: "Encaminhada por", none: "Nenhuma unidade com esse nome" },
};

interface ForwardFormProps {
  request: CitizenRequest;
  /** Depois de encaminhar: o foco vai para o título do painel (o formulário some ou recomeça) */
  onForwarded: () => void;
  /**
   * O encaminhamento vai tirar o pedido da vista de quem encaminhou (ouvidoria
   * para unidade fora do acesso dela): `true` antes de gravar, `false` se falhar.
   */
  onLeaving?: (leaving: boolean) => void;
}

/** Escolher a outra secretaria, o motivo (vai para as observações internas) e encaminhar. */
function ForwardForm({ request, onForwarded, onLeaving }: ForwardFormProps) {
  const { actor, buildingScope } = useAuth();
  const copy = COPY[request.kind];
  const { data, loading } = useBuildings("PUBLIC");
  const targets = (data ?? []).filter((b) => b.active && b.id !== request.buildingId);
  const [to, setTo] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const target = targets.find((b) => b.id === to);
    if (!actor || !target) return;
    setBusy(true);
    // Na ouvidoria, unidade fora do acesso: o pedido sai da lista dela já na gravação local
    const leaves = request.kind === "ombudsman" && buildingScope !== null && !buildingScope.includes(target.id);
    if (leaves) onLeaving?.(true);
    try {
      await forwardRequest(request, target, reason || null, actor);
      notifications.show({ message: `${copy.sent} ${target.name}.`, color: "mata" });
      setTo(null);
      setReason("");
      onForwarded();
    } catch (e: unknown) {
      if (leaves) onLeaving?.(false);
      // Notificação, e não aviso no formulário: na ouvidoria o pedido pode já ter saído da lista
      notifications.show({ title: "Não foi possível encaminhar", message: errorMessage(e), color: "barro" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Select
        label="Encaminhar para"
        placeholder={loading ? "Carregando…" : `Escolha a ${copy.word.toLowerCase()}`}
        data={unitOptions(targets)}
        searchable
        nothingFoundMessage={copy.none}
        disabled={loading}
        value={to}
        onChange={setTo}
      />
      <Textarea
        label="Motivo"
        description="Opcional. Fica nas observações internas, junto com quem encaminhou."
        autosize
        minRows={2}
        maxLength={FORWARD_REASON_MAX}
        value={reason}
        onChange={(e) => setReason(e.currentTarget.value)}
      />
      <Button variant="light" leftSection={<IconArrowForwardUp size={18} aria-hidden />} onClick={submit} loading={busy} disabled={!to}>
        Encaminhar
      </Button>
    </>
  );
}

/** Quem encaminhou por último e quando (a observação interna tem o motivo) */
function LastForward({ request }: { request: CitizenRequest }) {
  if (!request.forwardedByName) return null;
  return (
    <Text size="sm" c="dimmed">
      {COPY[request.kind].by} {request.forwardedByName}
      {request.forwardedAt ? ` em ${formatDateTime(request.forwardedAt)}` : ""}.
    </Text>
  );
}

/**
 * A secretaria (ou unidade) que atende o pedido e, para quem o atende, o
 * encaminhamento para outra: o cidadão escolheu errado ou não escolheu.
 */
export function ForwardPanel({ request, onLeaving }: { request: CitizenRequest; onLeaving?: (leaving: boolean) => void }) {
  const { isManager, buildingScope } = useAuth();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const { word } = COPY[request.kind];
  const mine = canHandle(request, isManager, buildingScope);
  const open = isOpenStatus(request.status);
  const none = open && mine ? "Sem secretaria definida: encaminhe para a secretaria certa." : "Sem secretaria definida.";
  return (
    <Paper withBorder p="md" bg="var(--app-surface)">
      <Stack gap="sm">
        <Title order={3} fz="md" ref={titleRef} tabIndex={-1}>
          {word} responsável
        </Title>
        <Text fw={600}>{request.buildingName || none}</Text>
        <LastForward request={request} />
        {mine && open && (
          <ForwardForm
            key={`${request.id}-${request.buildingId ?? ""}`}
            request={request}
            onForwarded={() => titleRef.current?.focus()}
            onLeaving={onLeaving}
          />
        )}
      </Stack>
    </Paper>
  );
}

import { Alert, Button, Paper, Select, Stack, Text, Textarea, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowForwardUp } from "@tabler/icons-react";
import { useState } from "react";
import { useAuth } from "@/auth/AuthContext";
import { FORWARD_REASON_MAX, forwardRequest } from "@/data/requests";
import { canHandle } from "@/domain/handling";
import { isOpenStatus } from "@/domain/status";
import type { CitizenRequest } from "@/domain/types";
import { useBuildings } from "@/hooks/useAdminData";
import { errorMessage } from "@/lib/errors";

const UNIT_WORD = { issues: "Secretaria", ombudsman: "Unidade" } as const;

interface ForwardFormProps {
  request: CitizenRequest;
  word: string;
}

/** Escolher a outra secretaria, o motivo (vai para as observações internas) e encaminhar. */
function ForwardForm({ request, word }: ForwardFormProps) {
  const { actor } = useAuth();
  const { data, loading } = useBuildings("PUBLIC");
  const targets = (data ?? []).filter((b) => b.active && b.id !== request.buildingId);
  const [to, setTo] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const target = targets.find((b) => b.id === to);
    if (!actor || !target) return;
    setBusy(true);
    setError(null);
    try {
      await forwardRequest(request, target, reason || null, actor);
      notifications.show({ message: `Encaminhada para ${target.name}.`, color: "mata" });
      setTo(null);
      setReason("");
    } catch (e: unknown) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Select
        label="Encaminhar para"
        placeholder={loading ? "Carregando…" : `Escolha a ${word.toLowerCase()}`}
        data={targets.map((b) => ({ value: b.id, label: b.name }))}
        searchable
        nothingFoundMessage="Nenhuma unidade com esse nome"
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
      {error && <Alert color="barro">{error}</Alert>}
      <Button variant="light" leftSection={<IconArrowForwardUp size={18} aria-hidden />} onClick={submit} loading={busy} disabled={!to}>
        Encaminhar
      </Button>
    </>
  );
}

/**
 * A secretaria (ou unidade) que atende o pedido e, para quem o atende, o
 * encaminhamento para outra: o cidadão escolheu errado ou não escolheu.
 */
export function ForwardPanel({ request }: { request: CitizenRequest }) {
  const { isManager, buildingScope } = useAuth();
  const word = UNIT_WORD[request.kind];
  const mine = canHandle(request, isManager, buildingScope);
  const open = isOpenStatus(request.status);
  return (
    <Paper withBorder p="md" bg="var(--app-surface)">
      <Stack gap="sm">
        <Title order={3} fz="md">
          {word} responsável
        </Title>
        <Text fw={600}>{request.buildingName || "Sem secretaria definida: encaminhe para a secretaria certa."}</Text>
        {mine && open && <ForwardForm key={`${request.id}-${request.buildingId ?? ""}`} request={request} word={word} />}
      </Stack>
    </Paper>
  );
}

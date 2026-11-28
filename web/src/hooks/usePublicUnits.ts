import { useMemo } from "react";
import { watchBuildings } from "@/data/buildings";
import type { Building } from "@/domain/types";
import { useWatch } from "./useWatch";

export interface PublicUnits {
  units: Building[];
  loading: boolean;
  error: string | null;
  retry: () => void;
}

/** Unidades públicas ativas (secretarias, escolas, postos…), para o cidadão escolher. */
export function usePublicUnits(): PublicUnits {
  const watcher = useMemo(() => watchBuildings("PUBLIC"), []);
  const { data, loading, error, retry } = useWatch(watcher);
  const units = useMemo(() => (data ?? []).filter((b) => b.active), [data]);
  return { units, loading, error, retry };
}

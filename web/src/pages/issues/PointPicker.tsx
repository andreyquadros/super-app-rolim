import { Button } from "@mantine/core";
import { IconCrosshair } from "@tabler/icons-react";
import { useState } from "react";
import { AimedPicker } from "@/components/map/AimedPicker";
import { CITY_CENTER } from "@/config/city";
import type { LatLng } from "@/domain/geo";
import classes from "./NewIssue.module.css";

const MAP_HEIGHT = 300;

interface PointPickerProps {
  value: LatLng | null;
  onChange: (point: LatLng) => void;
}

/**
 * Mapa do passo 2 com três jeitos de marcar o ponto: tocar no mapa, arrastar o
 * marcador ou mover o mapa até a mira e marcar o centro (botão ou Enter no
 * mapa). O último serve a quem usa teclado ou acionador e não tem GPS.
 */
export function PointPicker({ value, onChange }: PointPickerProps) {
  const [center, setCenter] = useState<LatLng>(value ?? CITY_CENTER);

  return (
    <>
      <AimedPicker aim="always" className={classes.map} value={value} onChange={onChange} height={MAP_HEIGHT} onCenterChange={setCenter} />
      <Button
        variant="default"
        size="lg"
        radius="xl"
        className={classes.center}
        leftSection={<IconCrosshair size={22} aria-hidden />}
        onClick={() => onChange({ ...center })}
      >
        Marcar o centro do mapa
      </Button>
    </>
  );
}

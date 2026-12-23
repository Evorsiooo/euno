import { useEffect, useState } from "react";
import { screenTimings } from "../../../entities/station/timings";
import { Meter } from "../../../shared/ui/meter";
import { useFullLook } from "../model/look";
import { playerLevel } from "../model/runtime";

const reduced = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Only this redraws as the level moves. With reduced motion it is redrawn once a second. */
function Moving() {
  const [level, setLevel] = useState<number | null>(null);
  useEffect(() => {
    const { audioCheckDrawMs, stillMeterMs } = screenTimings();
    const timer = setInterval(() => setLevel(playerLevel()), reduced() ? stillMeterMs : audioCheckDrawMs);
    return () => clearInterval(timer);
  }, []);
  return level === null ? null : <Meter label="Level" value={level} text={`${level}%`} />;
}

/** The sound level of the music, on the full quality level only (ADR 0001): lighter levels draw nothing that moves. */
export function LevelMeter() {
  return useFullLook() ? <Moving /> : null;
}

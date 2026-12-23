import { useEffect, useState } from "react";
import { screenTimings } from "../../../entities/station/timings";
import { Meter } from "../../../shared/ui/meter";
import { useFullLook } from "../model/look";
import { playerLevel } from "../model/runtime";

const reduced = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Only this redraws as the level moves. With reduced motion it is redrawn once a second. */
function Moving() {
  // Drawn from the start, so nothing on the page moves when sound begins.
  const [level, setLevel] = useState(0);
  useEffect(() => {
    const { audioCheckDrawMs, stillMeterMs } = screenTimings();
    const timer = setInterval(() => setLevel(playerLevel() ?? 0), reduced() ? stillMeterMs : audioCheckDrawMs);
    return () => clearInterval(timer);
  }, []);
  return <Meter label="Level" value={level} text={`${level}%`} />;
}

/** The sound level of the music, on the full quality level only (ADR 0001): lighter levels draw nothing that moves. */
export function LevelMeter() {
  return useFullLook() ? <Moving /> : null;
}

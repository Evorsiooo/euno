import { Button } from "../../../shared/ui/button";
import { Meter } from "../../../shared/ui/meter";
import { Section } from "../../../shared/ui/section";
import { SelectField } from "../../../shared/ui/select";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { useStudioSettings, type StudioSettings } from "../model/studioSettings";
import { useAudioCheck, type Check } from "../model/useAudioCheck";

/** The words under the meter, from the loudest moment of the last seconds (never colour alone). */
export function levelWords(peakDb: number | null, { micLowDb, micHighDb }: Pick<StudioSettings, "micLowDb" | "micHighDb">): string {
  if (peakDb === null) return "Say something to check the level.";
  if (peakDb > micHighDb) return "Input level is too high";
  return peakDb < micLowDb ? "Input level is too low" : "Input level is good";
}

/** The meter shows the top 60 dB under full scale. */
const onMeter = (db: number) => Math.min(100, Math.max(0, Math.round(((db + 60) / 60) * 100)));

function Ready({ check, settings, onDevice }: { check: Extract<Check, { status: "ready" }>; settings: StudioSettings; onDevice: (id: string) => void }) {
  return (
    <>
      <SelectField label="Input" value={check.inputId} onChange={(event) => onDevice(event.target.value)} options={check.inputs.map((i) => ({ value: i.id, label: i.name }))} />
      <Meter label="Level" value={check.rmsDb === null ? 0 : onMeter(check.rmsDb)} text={check.rmsDb === null ? "No reading yet" : `${Math.round(check.rmsDb)} dB`} />
      <p className="text-fg">{levelWords(check.peakDb, settings)}</p>
    </>
  );
}

/** The Studio's Audio check page: be sure the microphone works before listeners hear it. */
export function AudioCheckScreen({ onContinue }: { onContinue: () => void }) {
  const { check, choice, choose, retry } = useAudioCheck();
  const settings = useStudioSettings();
  return (
    <>
      <TopBar title="Audio check" />
      <div className="min-w-0 max-w-180 px-3 tablet:px-6">
        <Section title="Microphone" description="Nothing here is sent to listeners.">
          {check.status === "looking" ? <p role="status" className="text-fg-muted">Looking for your microphone</p> : null}
          {check.status === "none" || check.status === "refused" ? (
            <ErrorState title={check.status === "none" ? "No microphone found" : "Microphone access is off"} action={<Button onClick={retry}>Try again</Button>}>
              {check.status === "none" ? "Plug one in or check your browser settings." : "Allow it in your browser, then try again."}
            </ErrorState>
          ) : null}
          {check.status === "ready" ? <Ready check={check} settings={settings} onDevice={(deviceId) => choose({ deviceId })} /> : null}
          <SelectField
            label="What it carries"
            value={choice.music ? "music" : "speech"}
            onChange={(event) => choose({ music: event.target.value === "music" })}
            options={[{ value: "speech", label: "Speech" }, { value: "music", label: "Music or line-in" }]}
            hint="Music or line-in turns off echo cancelling and automatic level. A show already on air keeps the input it started with."
          />
          <div>
            <Button variant="primary" disabled={check.status !== "ready"} onClick={onContinue}>
              Looks good, continue
            </Button>
          </div>
        </Section>
      </div>
    </>
  );
}

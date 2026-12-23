import type { ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { OutputField } from "../../../entities/output/output-field";
import { Meter } from "../../../shared/ui/meter";
import { SelectField } from "../../../shared/ui/select";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { useCohost } from "../model/cohostShow";
import { useStudioShow } from "../model/show";
import { useStudioSettings, type StudioSettings } from "../model/studioSettings";
import { useAudioCheck, type Check } from "../model/useAudioCheck";

/** The words under the meter, from the loudest moment of the last seconds (never colour alone). */
export function levelWords(peakDb: number | null, { micLowDb, micHighDb }: Pick<StudioSettings, "micLowDb" | "micHighDb">): string {
  if (peakDb === null) return "Say something to check the level.";
  if (peakDb > micHighDb) return "Input level is too high";
  return peakDb < micLowDb ? "Input level is too low" : "Input level is good";
}

/** The level now, and the loudest moment of the last seconds, which is what the words below judge. */
export function levelNumbers(rmsDb: number | null, peakDb: number | null): string {
  if (rmsDb === null) return "No reading yet";
  const now = `${Math.round(rmsDb)} dB`;
  return peakDb === null ? now : `${now} · loudest ${Math.round(peakDb)} dB`;
}

/** The meter shows the top 60 dB under full scale. */
const onMeter = (db: number) => Math.min(100, Math.max(0, Math.round(((db + 60) / 60) * 100)));

function Ready({ check, settings, onDevice }: { check: Extract<Check, { status: "ready" }>; settings: StudioSettings; onDevice: (id: string) => void }) {
  return (
    <>
      <SelectField label="Input" value={check.inputId} onChange={(event) => onDevice(event.target.value)} options={check.inputs.map((i) => ({ value: i.id, label: i.name }))} />
      <Meter label="Level" value={check.rmsDb === null ? 0 : onMeter(check.rmsDb)} text={levelNumbers(check.rmsDb, check.peakDb)} />
      <p className="text-fg">{levelWords(check.peakDb, settings)}</p>
      <OutputField />
    </>
  );
}

const PROBLEM = {
  none: { title: "No microphone found", text: "Plug one in or check your browser settings." },
  refused: { title: "Microphone access is off", text: "Allow it in your browser, then try again." },
  busy: { title: "Your microphone could not be opened", text: "Close other programs that use it, then try again." },
} as const;

/** One titled box in a centred column, the shape the off-air Live page has. */
function Card({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-180 min-w-0 flex-col px-3 py-6 tablet:px-6">
      <section aria-label={title} className="flex min-w-0 flex-col gap-3 rounded-surface border border-line bg-surface p-5">
        <h2 className="text-title font-semibold break-anywhere">{title}</h2>
        <p className="break-anywhere text-fg-muted">{description}</p>
        {children}
      </section>
    </div>
  );
}

/**
 * The Studio's Audio check page: be sure the microphone works before listeners hear it. It is closed while on air:
 * opening the microphone a second time could take it away from the show on some phones.
 */
export function AudioCheckScreen({ onContinue }: { onContinue: () => void }) {
  const show = useStudioShow();
  const cohosting = useCohost().phase !== "out";
  if (show.phase !== "live" && !cohosting) return <Checking onContinue={onContinue} />;
  return (
    <>
      <TopBar title="Audio check" />
      <Card title="You are on air" description="Check your microphone before a show, not during one.">
        <div>
          <Button variant="primary" onClick={onContinue}>
            Return to Studio
          </Button>
        </div>
      </Card>
    </>
  );
}

function Checking({ onContinue }: { onContinue: () => void }) {
  const { check, choice, choose, retry } = useAudioCheck();
  const settings = useStudioSettings();
  return (
    <>
      <TopBar title="Audio check" />
      <Card title="Microphone" description="Nothing here is sent to listeners.">
        {check.status === "looking" ? <p role="status" className="text-fg-muted">Looking for your microphone</p> : null}
        {check.status === "none" || check.status === "refused" || check.status === "busy" ? (
          <ErrorState title={PROBLEM[check.status].title} action={<Button onClick={retry}>Try again</Button>}>
            {PROBLEM[check.status].text}
          </ErrorState>
        ) : null}
        {check.status === "ready" ? <Ready check={check} settings={settings} onDevice={(deviceId) => choose({ deviceId })} /> : null}
        <SelectField
          label="What it carries"
          value={choice.music ? "music" : "speech"}
          onChange={(event) => choose({ music: event.target.value === "music" })}
          options={[{ value: "speech", label: "Speech" }, { value: "music", label: "Music or line-in" }]}
          hint="Speech evens out your voice. Music or line-in is sent as it is."
        />
        <div>
          <Button variant="primary" disabled={check.status !== "ready"} onClick={onContinue}>
            Looks good, continue
          </Button>
        </div>
      </Card>
    </>
  );
}

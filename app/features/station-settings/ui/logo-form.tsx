import { useState, type FormEvent } from "react";
import { STATION_LOGO_OWNERS, paletteOf, type ThemeMode } from "../../../../core";
import { removePicture, setPicture, type PictureOutcome } from "../../../entities/picture/picture";
import { refreshStation, useStation } from "../../../entities/station/station";
import { Notice } from "../../../shared/ui/notice";
import { PictureField, type PictureChoice } from "../../../shared/ui/picture-field";
import type { SaveResult } from "../../../shared/ui/result-notice";
import { SaveBar, Seen } from "../../../shared/ui/save-bar";

type Slot = keyof typeof STATION_LOGO_OWNERS;
type Choices = Partial<Readonly<Record<Slot, Exclude<PictureChoice, null>>>>;

const SLOTS: readonly { readonly slot: Slot; readonly label: string; readonly wide: boolean; readonly mode: ThemeMode }[] = [
  { slot: "logoUrl", label: "Square logo", wide: false, mode: "light" },
  { slot: "logoDarkUrl", label: "Square logo for dark mode", wide: false, mode: "dark" },
  { slot: "wideLogoUrl", label: "Wide logo", wide: true, mode: "light" },
  { slot: "wideLogoDarkUrl", label: "Wide logo for dark mode", wide: true, mode: "dark" },
];

async function send(slot: Slot, choice: Exclude<PictureChoice, null>): Promise<PictureOutcome> {
  const signal = new AbortController().signal;
  const owner = STATION_LOGO_OWNERS[slot];
  try {
    return choice === "remove" ? await removePicture("station_logo", owner, signal) : await setPicture("station_logo", owner, choice.file, signal);
  } catch {
    return "failed";
  }
}

/** Sends every changed picture, one at a time. Says which are left to do, and whether a file could not be used. */
async function sendAll(choices: Choices): Promise<{ readonly left: Choices; readonly result: SaveResult }> {
  const left: Partial<Record<Slot, Exclude<PictureChoice, null>>> = {};
  let result: SaveResult = "saved";
  for (const [slot, choice] of Object.entries(choices) as [Slot, Exclude<PictureChoice, null>][]) {
    const outcome = await send(slot, choice);
    if (outcome === "done") continue;
    left[slot] = choice;
    result = outcome === "unusable" ? "invalid" : "failed";
  }
  return { left, result };
}

/** The station's logos (ux-spec 6.1): square and wide, each with an optional one for dark mode. */
export function LogoForm() {
  const station = useStation();
  const [choices, setChoices] = useState<Choices>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<SaveResult>(null);
  const dirty = Object.keys(choices).length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || saving) return;
    setSaving(true);
    setResult(null);
    void sendAll(choices).then((done) => {
      setSaving(false);
      setResult(done.result);
      // A picture chosen while this was running stays chosen.
      setChoices((now) => Object.fromEntries(Object.entries(now).filter(([slot, choice]) => choices[slot as Slot] !== choice || done.left[slot as Slot] !== undefined)));
      refreshStation();
    });
  };
  const change = (slot: Slot, next: PictureChoice) => {
    setResult(null);
    setChoices((now) => {
      const rest = Object.fromEntries(Object.entries(now).filter(([name]) => name !== slot)) as Choices;
      return next === null ? rest : { ...rest, [slot]: next };
    });
  };
  const discard = () => {
    setResult(null);
    setChoices({});
  };
  return (
    <form onSubmit={submit} className="flex max-w-180 min-w-0 flex-col gap-4" aria-label="Station logo">
      <p className="break-anywhere text-fg-muted">
        The square logo stands beside the station name and is the icon of the browser tab. A wide logo takes the place of both in the menu. The dark mode ones are optional and are used only beside the light one.
      </p>
      {result === "invalid" ? (
        <Seen>
          <Notice tone="error">That file cannot be used as a picture.</Notice>
        </Seen>
      ) : null}
      <div className="grid min-w-0 grid-cols-1 gap-4 tablet:grid-cols-2">
        {SLOTS.map(({ slot, label, wide, mode }) => (
          <PictureField key={slot} label={label} wide={wide} backdrop={paletteOf(station.colors, mode).side} url={station[slot]} choice={choices[slot] ?? null} onChange={(next) => change(slot, next)} />
        ))}
      </div>
      <SaveBar result={result} dirty={dirty} saving={saving} onDiscard={discard} />
    </form>
  );
}

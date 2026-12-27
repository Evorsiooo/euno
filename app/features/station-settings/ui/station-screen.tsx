import { Explained, Guided } from "../../../entities/guides/guide";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { LoadingRows } from "../../../shared/ui/loading";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { LogoForm } from "./logo-form";
import { formFromAnswer, type StationForm } from "../model/stationForm";
import { useGroupRules, type GroupRules } from "../../../entities/settings/useDescribed";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { useStationSettings, type SaveResult } from "../model/useStationSettings";

const ZONES_LIST = "station-time-zones";

let zones: readonly string[] | null = null;

/** The zone names the browser knows, listed once (about 400 entries; rebuilding them on each keystroke is wasteful). */
function zoneNames(): readonly string[] {
  if (zones !== null) return zones;
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = [];
  }
  return zones;
}

function Form({ initial, rules, saving, result, onSave }: { rules: GroupRules; initial: StationForm; saving: boolean; result: SaveResult; onSave: (form: StationForm) => void }) {
  const [form, setForm] = useState(initial);
  // A fresh read (after Try again) replaces the values; typing never does.
  useEffect(() => setForm(initial), [initial]);
  const saved = useBaseline(initial, result);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    saved.sending(form);
    onSave(form);
  };
  const defaults = formFromAnswer({ settings: rules.defaults });
  const set = (key: keyof StationForm) => (event: { target: { value: string } }) => setForm({ ...form, [key]: event.target.value });
  return (
    <form onSubmit={submit} className="flex max-w-180 min-w-0 flex-col gap-4" aria-label="Station details">
      <TextField label="Station name" name="station-name" required maxLength={80} value={form.name} onChange={set("name")} />
      <TextField label="Tagline" name="station-tagline" maxLength={160} value={form.tagline} onChange={set("tagline")} hint="A short line under the name. Optional." />
      <TextField label="Time zone" name="station-time-zone" list={ZONES_LIST} autoCapitalize="none" spellCheck={false} value={form.timeZone} onChange={set("timeZone")} hint="For example Europe/Paris. Used for schedules and times." />
      <datalist id={ZONES_LIST}>
        {zoneNames().map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {defaults === null ? null : <ResetDefaults page="station" onReset={() => setForm({ ...defaults, timeoutSeconds: form.timeoutSeconds })} />}
      <SaveBar result={result} dirty={saved.dirty(form)} saving={saving} onDiscard={() => setForm(saved.baseline)} />
    </form>
  );
}

/** The Admin "Station" settings page (ux-spec 6.1): name, tagline, time zone, and the logos. */
export function StationScreen() {
  const { load, reload, saving, result, save } = useStationSettings();
  const rules = useGroupRules("station");
  return (
    <>
      <TopBar title="Station" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <LoadingRows label="Loading the station details" className="max-w-180" />
        ) : load.status === "error" ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <Guided>
            <div className="guide-wide flex max-w-180 min-w-0 flex-col">
              <Explained name="the station name" pieces={[{ title: "Name your station" }]}>
              <Section title="Name and time" description="How the station calls itself, and the clock it keeps.">
                <Form initial={load.form} rules={rules} saving={saving} result={result} onSave={save} />
              </Section>
              </Explained>
              <Section title="Logos" description="The square logo stands beside the station name and is the icon of the browser tab. A wide logo takes the place of both in the menu. The dark mode ones are optional and are used only beside the light one.">
                <LogoForm />
              </Section>
            </div>
          </Guided>
        )}
      </div>
    </>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Skeleton } from "../../../shared/ui/loading";
import { Notice } from "../../../shared/ui/notice";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { LogoForm } from "./logo-form";
import type { StationForm } from "../model/stationForm";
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

function ResultNotice({ result }: { result: SaveResult }) {
  if (result === "saved") return <Notice tone="synced">Saved.</Notice>;
  if (result === "invalid") return <Notice tone="error">Check the details and try again.</Notice>;
  if (result === "failed") return <Notice tone="error">Could not save. Try again.</Notice>;
  return null;
}

function Form({ initial, saving, result, onSave }: { initial: StationForm; saving: boolean; result: SaveResult; onSave: (form: StationForm) => void }) {
  const [form, setForm] = useState(initial);
  // A fresh read (after Try again) replaces the values; typing never does.
  useEffect(() => setForm(initial), [initial]);
  const saved = useBaseline(initial, result);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    saved.sending(form);
    onSave(form);
  };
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
      <TextField label="Request time limit (seconds)" name="station-timeout" inputMode="numeric" value={form.timeoutSeconds} onChange={set("timeoutSeconds")} hint="How long the sign-in screens wait for an answer before they give up." />
      <ResultNotice result={result} />
      <SaveBar dirty={saved.dirty(form)} saving={saving} onDiscard={() => setForm(saved.baseline)} />
    </form>
  );
}

/** The Admin "Station" settings page (ux-spec 6.1): name, tagline, time zone. The logo has its own save. */
export function StationScreen() {
  const { load, reload, saving, result, save } = useStationSettings();
  return (
    <>
      <TopBar title="Station" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <div role="status" aria-label="Loading the station details" className="flex max-w-180 flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : load.status === "error" ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <div className="flex min-w-0 flex-col gap-8">
            <Form initial={load.form} saving={saving} result={result} onSave={save} />
            <LogoForm />
          </div>
        )}
      </div>
    </>
  );
}

import { Button } from "../../../shared/ui/button";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { field } from "../../../entities/session/json";
import { useGroupRules, type GroupRules } from "../../../entities/settings/useDescribed";
import { useGroup } from "../../../entities/settings/useGroup";
import { NumberField } from "../../../shared/ui/number-field";
import { SaveBar } from "../../../shared/ui/save-bar";
import { Section } from "../../../shared/ui/section";
import { SelectField } from "../../../shared/ui/select";
import { ErrorState } from "../../../shared/ui/states";
import { PRESETS } from "./words";

type Saved = Readonly<Record<string, unknown>> & { readonly everyHours: number; readonly keep: number; readonly preset: string };

function parseSettings(settings: unknown): Saved | null {
  const [everyHours, keep, preset] = ["everyHours", "keep", "preset"].map((key) => field(settings, key));
  return typeof everyHours === "number" && typeof keep === "number" && typeof preset === "string" ? { ...(settings as Record<string, unknown>), everyHours, keep, preset } : null;
}

const number = (value: string): number => (value.trim() === "" ? Number.NaN : Number(value));

function Form({ initial, rules, saver }: { initial: Saved; rules: GroupRules; saver: ReturnType<typeof useGroup<Saved>> }) {
  const [saved, setSaved] = useState(initial);
  const [every, setEvery] = useState(String(initial.everyHours));
  const [keep, setKeep] = useState(String(initial.keep));
  const [preset, setPreset] = useState(initial.preset);
  const sent = useRef(initial);
  useEffect(() => {
    if (saver.result === "saved") setSaved(sent.current);
  }, [saver.result]);
  const dirty = every !== String(saved.everyHours) || keep !== String(saved.keep) || preset !== saved.preset;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    sent.current = { ...saved, everyHours: number(every), keep: number(keep), preset };
    saver.save(sent.current);
  };
  return (
    <form onSubmit={submit} noValidate aria-label="Backup schedule" className="flex min-w-0 flex-col gap-3">
      <NumberField label="Hours between backups" name="backup-every" range={rules.range("everyHours")} hint="0 makes none by itself." value={every} onChange={(e) => (saver.clearResult(), setEvery(e.target.value))} />
      <NumberField label="Backups to keep" name="backup-keep" range={rules.range("keep")} value={keep} onChange={(e) => (saver.clearResult(), setKeep(e.target.value))} />
      <SelectField label="What they hold" name="backup-preset" options={PRESETS} value={preset} onChange={(e) => (saver.clearResult(), setPreset(e.target.value))} />
      <SaveBar
        result={saver.result}
        dirty={dirty}
        saving={saver.saving}
        onDiscard={() => {
          saver.clearResult();
          setEvery(String(saved.everyHours));
          setKeep(String(saved.keep));
          setPreset(saved.preset);
        }}
      />
    </form>
  );
}

export function ScheduleForm() {
  const saver = useGroup("backups", parseSettings);
  const rules = useGroupRules("backups");
  return (
    <Section title="Schedule" description="A backup that is due starts the next time someone listens or uses the station.">
      {saver.load.status === "ready" ? <Form initial={saver.load.value} rules={rules} saver={saver} /> : null}
      {saver.load.status === "error" ? <ErrorState compact title="Could not load these settings" action={<Button onClick={saver.reload}>Try again</Button>} /> : null}
    </Section>
  );
}

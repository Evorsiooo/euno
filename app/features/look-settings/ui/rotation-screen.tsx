import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../../../shared/ui/button";
import { TextField } from "../../../shared/ui/field";
import { Section } from "../../../shared/ui/section";
import { useGroup } from "../../../entities/settings/useGroup";
import { ResultNotice } from "../../../shared/ui/result-notice";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { badFields, FIELDS, rotationBody, rotationFromSettings, sameRotation, type RotationForm } from "../model/rotation";

function Form({ initial, onSave, onEdit, saving, result }: { initial: RotationForm; onSave: (body: unknown) => void; onEdit: () => void; saving: boolean; result: Parameters<typeof ResultNotice>[0]["result"] }) {
  const [form, setForm] = useState(initial);
  const [tried, setTried] = useState(false);
  // What is saved: the loaded values, then whatever was last saved, so "unsaved" ends after a successful save.
  const [baseline, setBaseline] = useState(initial);
  const sent = useRef(initial);
  useEffect(() => {
    setForm(initial);
    setBaseline(initial);
  }, [initial]);
  useEffect(() => {
    if (result === "saved") setBaseline(sent.current);
  }, [result]);
  const bad = tried ? badFields(form) : [];
  // "Saved" ends "unsaved" in the same render; the baseline catches up in a later effect.
  const dirty = result !== "saved" && !sameRotation(form, baseline);
  // Read at the moment the page closes, so the answer never lags a render behind.
  const dirtyNow = useRef(dirty);
  dirtyNow.current = dirty;
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (dirtyNow.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, []);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (badFields(form).length !== 0) return;
    sent.current = form;
    onSave(rotationBody(form));
  };
  return (
    <form onSubmit={submit} noValidate className="flex max-w-dialog min-w-0 flex-col" aria-label="Rotation">
      <Section title="Repeat avoidance" description="How long Auto-DJ waits before it plays the same track, artist or album again. If every choice is blocked, it relaxes the rules rather than going silent.">
        {FIELDS.map((f) => (
          <TextField
            key={f.key}
            label={f.label}
            name={`rotation-${f.key}`}
            inputMode="numeric"
            hint={f.hint}
            value={form[f.key]}
            onChange={(e) => {
              onEdit();
              setForm({ ...form, [f.key]: e.target.value });
            }}
            {...(bad.includes(f.key) ? { error: "Enter a whole number of minutes." } : {})}
          />
        ))}
      </Section>
      <ResultNotice result={result} />
      <Button type="submit" variant="primary" disabled={saving} focusableWhenDisabled className="mt-4 self-start">
        {saving ? "Saving" : "Save changes"}
      </Button>
    </form>
  );
}

/** The Admin "Rotation" settings page (ux-spec 6.8): the repeat-avoidance windows for track, artist and album. */
export function RotationScreen() {
  const { load, reload, saving, result, save, clearResult } = useGroup("rotation", rotationFromSettings);
  return (
    <SettingsPage title="Rotation" load={load} reload={reload}>
      {(value) => <Form initial={value} onSave={save} onEdit={clearResult} saving={saving} result={result} />}
    </SettingsPage>
  );
}

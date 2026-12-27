import { useEffect, useRef, useState, type FormEvent } from "react";
import { NumberField } from "../../../shared/ui/number-field";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { PresetPicker } from "../../../entities/settings/preset-picker";
import { useGroupRules, type GroupRules } from "../../../entities/settings/useDescribed";
import { Fold } from "../../../shared/ui/fold";
import { Section } from "../../../shared/ui/section";
import { useGroup } from "../../../entities/settings/useGroup";
import type { ResultNotice } from "../../../shared/ui/result-notice";
import { SaveBar } from "../../../shared/ui/save-bar";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { badFields, FIELDS, rotationBody, rotationFromSettings, sameRotation, type RotationForm } from "../model/rotation";

function Form({ initial, rules, onSave, onEdit, saving, result }: { rules: GroupRules; initial: RotationForm; onSave: (body: unknown) => void; onEdit: () => void; saving: boolean; result: Parameters<typeof ResultNotice>[0]["result"] }) {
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
  // "Saved" ends "unsaved" in the same render; the baseline catches up in a later effect.
  const dirty = result !== "saved" && !sameRotation(form, baseline);
  const defaults = rotationFromSettings(rules.defaults);
  const choices = rules.presets.flatMap((preset) => {
    const values = rotationFromSettings(preset.values);
    return values === null ? [] : [{ preset, values }];
  });
  // Folded as on Studio defaults, until opened by hand or by a box that could not be read.
  const [unfolded, setUnfolded] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (badFields(form).length !== 0) return setUnfolded(true);
    sent.current = form;
    onSave(rotationBody(form));
  };
  const boxes = FIELDS.map((f) => (
              <NumberField
                key={f.key}
                label={f.label}
                name={`rotation-${f.key}`}
                hint={f.hint}
                range={rules.range(f.setting) ?? {}}
                checked={tried}
                value={form[f.key]}
                onChange={(e) => {
                  onEdit();
                  setForm({ ...form, [f.key]: e.target.value });
                }}
              />
            ));
  return (
    <form onSubmit={submit} noValidate className="flex max-w-180 min-w-0 flex-col" aria-label="Rotation">
      <Section title="Repeat avoidance" description="How long Auto-DJ waits before it plays the same track, artist or album again. If every choice is blocked, it relaxes the rules rather than going silent.">
        {choices.length === 0 ? null : (
          <PresetPicker
            name="rotation-preset"
            label="Rotation choices"
            presets={choices.map((choice) => choice.preset)}
            chosen={choices.find((choice) => sameRotation(form, choice.values))?.preset.id ?? null}
            onPick={(picked) => {
              const found = choices.find((choice) => choice.preset.id === picked.id);
              if (found === undefined) return;
              onEdit();
              setTried(false);
              setForm(found.values);
            }}
          />
        )}
        {choices.length === 0 ? (
          boxes
        ) : (
          <div className="min-w-0 border-t border-line">
            <Fold title="Change each setting" open={unfolded} onToggle={setUnfolded}>
              {boxes}
            </Fold>
          </div>
        )}
      </Section>
      {defaults === null ? null : (
        <ResetDefaults
          className="mt-4"
          page="rotation"
          onReset={() => {
            onEdit();
            setForm(defaults);
          }}
        />
      )}
      <SaveBar result={result} dirty={dirty} saving={saving} onDiscard={() => { onEdit(); setTried(false); setForm(baseline); }} />
    </form>
  );
}

/** The Admin "Rotation" settings page (ux-spec 6.8): the repeat-avoidance windows for track, artist and album. */
export function RotationScreen() {
  const { load, reload, saving, result, save, clearResult } = useGroup("rotation", rotationFromSettings);
  const rules = useGroupRules("rotation");
  return (
    <SettingsPage title="Rotation" load={load} reload={reload}>
      {(value) => <Form initial={value} rules={rules} onSave={save} onEdit={clearResult} saving={saving} result={result} />}
    </SettingsPage>
  );
}

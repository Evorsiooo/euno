import { useEffect, useState, type FormEvent } from "react";
import { useGroupRules } from "../../../entities/settings/useDescribed";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { SelectField } from "../../../shared/ui/select";
import { Slider } from "../../../shared/ui/slider";
import { ACCENT_FILL_LIGHTNESS, ACCENT_LABEL, THEME_CHOICES, TYPE_CHOICES, type ThemeChoice, type TypeChoice } from "../../../../core";
import { MAX_CHROMA, THEME_LABELS, TYPE_LABELS, appearanceFromSettings, labelContrast, roundTo, type Appearance } from "../model/appearance";
import { useGroup, type SaveResult } from "../../../entities/settings/useGroup";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { HomePreview } from "./home-preview";

/**
 * A sample of the accent as the main button will look: fill at 74% lightness, label in a very dark tint of the hue. It is drawn with
 * its own colours (the page tokens hold the saved accent, not this draft), using the same numbers as `app/styles/tokens.css`.
 */
function Preview({ hue, chroma }: { hue: number; chroma: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-2" aria-hidden="true">
      <span className="inline-flex min-h-touch items-center self-start rounded-control px-4 font-semibold" style={{ background: `oklch(${ACCENT_FILL_LIGHTNESS.normal * 100}% ${chroma} ${hue})`, color: `oklch(${ACCENT_LABEL.lightness * 100}% ${ACCENT_LABEL.chroma} ${hue})` }}>
        Sample button
      </span>
    </div>
  );
}

function Form({ initial, defaults, saving, result, onSave, onEdit }: { defaults: Appearance | null; initial: Appearance; saving: boolean; result: SaveResult; onSave: (value: Appearance) => void; onEdit: () => void }) {
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial]);
  const { ratio, readable } = labelContrast(draft);
  const saved = useBaseline(initial, result);
  const change = (next: Partial<Appearance>) => {
    onEdit();
    setDraft({ ...draft, ...next });
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!readable) return;
    saved.sending(draft);
    onSave(draft);
  };
  return (
    <form onSubmit={submit} className="flex max-w-180 min-w-0 flex-col gap-4" aria-label="Appearance">
      <Slider label="Accent colour (hue)" min={0} max={360} step={1} value={draft.accentHue} onValueChange={(v) => change({ accentHue: roundTo(v, 1) })} valueText={(v) => `${v} degrees`} />
      <Slider label="Accent strength" min={0} max={MAX_CHROMA} step={0.005} value={draft.accentChroma} onValueChange={(v) => change({ accentChroma: roundTo(v, 0.005) })} valueText={(v) => `${Math.round((v / MAX_CHROMA) * 100)} percent`} />
      <Preview hue={draft.accentHue} chroma={draft.accentChroma} />
      <p className="text-caption break-anywhere text-fg-muted">
        {/* Only the verdict is announced; the number changes on every slider step and stays quiet. */}
        <span id="accent-verdict" role="status">
          {readable ? "The button label is easy to read on this colour." : "This colour is too bright or too dark to read. Pick another one."}
        </span>{" "}
        <span>(Contrast {ratio.toFixed(1)} to 1.)</span>
      </p>
      <SelectField
        label="Default theme"
        value={draft.themeDefault}
        onChange={(e) => change({ themeDefault: e.target.value as ThemeChoice })}
        options={THEME_CHOICES.map((value) => ({ value, label: THEME_LABELS[value] }))}
        hint="What visitors see until they choose for themselves."
      />
      <SelectField
        label="Lettering"
        value={draft.typePreset}
        onChange={(e) => change({ typePreset: e.target.value as TypeChoice })}
        options={TYPE_CHOICES.map((value) => ({ value, label: TYPE_LABELS[value] }))}
      />
      <HomePreview look={draft} />
      {defaults === null ? null : <ResetDefaults page="appearance" onReset={() => change(defaults)} />}
      <SaveBar result={result} dirty={saved.dirty(draft)} saving={saving} blocked={!readable} {...(readable ? {} : { describedBy: "accent-verdict" })} onDiscard={() => change(saved.baseline)} />
    </form>
  );
}

/** The Admin "Appearance" settings page (ux-spec 6.2): the accent colour with its contrast check, and the default theme. */
export function AppearanceScreen() {
  const { load, reload, saving, result, save, clearResult } = useGroup("appearance", appearanceFromSettings);
  const rules = useGroupRules("appearance");
  return (
    <SettingsPage title="Appearance" load={load} reload={reload}>
      {(value) => <Form initial={value} defaults={appearanceFromSettings(rules.defaults)} saving={saving} result={result} onSave={save} onEdit={clearResult} />}
    </SettingsPage>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { useGroupRules } from "../../../entities/settings/useDescribed";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { SelectField } from "../../../shared/ui/select";
import { THEME_CHOICES, TYPE_CHOICES, type ThemeChoice, type ThemeMode, type TypeChoice } from "../../../../core";
import { THEME_LABELS, TYPE_LABELS, appearanceFromSettings, problemsOf, type Appearance } from "../model/appearance";
import { useGroup, type SaveResult } from "../../../entities/settings/useGroup";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { HomePreview } from "./home-preview";
import { ThemeFields } from "./theme-fields";

/** The mode the page shows now, so the colours being edited first are the ones in front of the person. */
function shownMode(): ThemeMode {
  const forced = document.documentElement.dataset.theme;
  if (forced === "light" || forced === "dark") return forced;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function Form({ initial, defaults, saving, result, onSave, onEdit }: { defaults: Appearance | null; initial: Appearance; saving: boolean; result: SaveResult; onSave: (value: Appearance) => void; onEdit: () => void }) {
  const [draft, setDraft] = useState(initial);
  useEffect(() => setDraft(initial), [initial]);
  const [mode, setMode] = useState(shownMode);
  const problems = problemsOf(draft.colors);
  const readable = problems.length === 0;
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
      <ThemeFields colors={draft.colors} mode={mode} onMode={setMode} onChange={(colors) => change({ colors })} />
      {/* Always on the page, so that a problem that appears is announced. */}
      <div id="theme-problems" role="status" className="flex min-w-0 flex-col gap-1 text-label font-semibold break-anywhere text-error empty:-mt-4">
        {problems.map((problem) => (
          <p key={problem}>{problem}</p>
        ))}
      </div>
      <SelectField
        label="Light or dark"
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
      <HomePreview look={draft} mode={mode} />
      {defaults === null ? null : <ResetDefaults page="appearance" onReset={() => change(defaults)} />}
      <SaveBar result={result} dirty={saved.dirty(draft)} saving={saving} blocked={!readable} {...(readable ? {} : { describedBy: "theme-problems" })} onDiscard={() => change(saved.baseline)} />
    </form>
  );
}

/** The Admin "Appearance" settings page (ux-spec 6.2): the theme's colours with their contrast check, light or dark, and the lettering. */
export function AppearanceScreen() {
  const { load, reload, saving, result, save, clearResult } = useGroup("appearance", appearanceFromSettings);
  const rules = useGroupRules("appearance");
  return (
    <SettingsPage title="Appearance" load={load} reload={reload}>
      {(value) => <Form initial={value} defaults={appearanceFromSettings(rules.defaults)} saving={saving} result={result} onSave={save} onEdit={clearResult} />}
    </SettingsPage>
  );
}

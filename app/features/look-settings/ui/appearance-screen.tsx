import { useEffect, useState, type FormEvent } from "react";
import { useGroupRules } from "../../../entities/settings/useDescribed";
import { ResetDefaults } from "../../../shared/ui/reset-defaults";
import { applyColors } from "../../../entities/station/colors";
import { applyAppearance, currentStation } from "../../../entities/station/station";
import { ChoiceCard } from "../../../shared/ui/choice-card";
import { Section } from "../../../shared/ui/section";
import { THEME_CHOICES, TYPE_CHOICES, type ThemeMode } from "../../../../core";
import { THEME_LABELS, TYPE_ABOUT, TYPE_LABELS, appearanceFromSettings, problemsOf, type Appearance } from "../model/appearance";
import { useGroup, type SaveResult } from "../../../entities/settings/useGroup";
import { SaveBar, useBaseline } from "../../../shared/ui/save-bar";
import { SettingsPage } from "../../../shared/ui/settings-page";
import { HomePreview } from "./home-preview";
import { ThemeFields } from "./theme-fields";

/**
 * Puts the unsaved look on this very page while it is being edited, in the mode whose colours are being edited. Colours
 * that cannot be read are not put on, so the page stays usable. Leaving puts the saved look back.
 */
function useLiveLook(draft: Appearance, mode: ThemeMode, readable: boolean): void {
  const [touched, setTouched] = useState(false);
  const [first] = useState(() => JSON.stringify([draft, mode]));
  const changed = touched || JSON.stringify([draft, mode]) !== first;
  useEffect(() => {
    if (!changed) return;
    setTouched(true);
    const root = document.documentElement;
    if (readable) applyColors(document, draft.colors);
    if (draft.typePreset === "standard") delete root.dataset.type;
    else root.dataset.type = draft.typePreset;
    root.dataset.theme = mode;
  }, [changed, draft, mode, readable]);
  useEffect(() => () => applyAppearance(currentStation()), []);
}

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
  useLiveLook(draft, mode, readable);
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
    <div className="flex min-w-0 flex-col gap-4 desktop:flex-row desktop:items-start desktop:gap-6">
      <form onSubmit={submit} className="flex max-w-180 min-w-0 flex-col desktop:flex-1" aria-label="Appearance">
        <ThemeFields colors={draft.colors} mode={mode} onMode={setMode} onChange={(colors) => change({ colors })} />
        {/* Always on the page, so that a problem that appears is announced. */}
        <div id="theme-problems" role="status" className="flex min-w-0 flex-col gap-1 pb-4 text-label font-semibold break-anywhere text-error empty:pb-0">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
        <Section title="What visitors see first" description="Light or dark when someone first arrives. Signed-in people can pick their own under Your settings. This is not the set of colours you are editing above.">
          <div role="radiogroup" aria-label="Light or dark for visitors" className="grid min-w-0 grid-cols-1 gap-2 tablet:grid-cols-3">
            {THEME_CHOICES.map((value) => (
              <ChoiceCard key={value} name="theme-default" title={THEME_LABELS[value]} checked={draft.themeDefault === value} onChange={() => change({ themeDefault: value })} />
            ))}
          </div>
        </Section>
        <Section title="Lettering">
          <div role="radiogroup" aria-label="Lettering" className="grid min-w-0 grid-cols-1 gap-2 tablet:grid-cols-3">
            {TYPE_CHOICES.map((value) => (
              <ChoiceCard key={value} name="type-preset" title={TYPE_LABELS[value]} about={TYPE_ABOUT[value]} checked={draft.typePreset === value} onChange={() => change({ typePreset: value })} />
            ))}
          </div>
        </Section>
        {defaults === null ? null : <ResetDefaults page="appearance" onReset={() => change(defaults)} />}
        <SaveBar result={result} dirty={saved.dirty(draft)} saving={saving} blocked={!readable} {...(readable ? {} : { describedBy: "theme-problems" })} onDiscard={() => change(saved.baseline)} />
      </form>
      <aside aria-label="Preview" className="min-w-0 desktop:sticky desktop:top-below-bar desktop:w-90 desktop:shrink-0">
        <HomePreview look={draft} mode={mode} />
      </aside>
    </div>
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

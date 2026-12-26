import { useId, useState } from "react";
import { THEME_KEYS, THEME_PRESETS, paletteOf, type ThemeColors, type ThemeMode, type ThemePreset } from "../../../../core";
import { ColorPicker } from "../../../shared/ui/color-picker";
import { Icon } from "../../../shared/ui/icons";
import { Section } from "../../../shared/ui/section";
import { Tabs } from "../../../shared/ui/tabs";
import { COLOR_LABELS, MODE_LABELS, presetOf, withColor } from "../model/appearance";

/** The preset's page, panel, text and button colours, light then dark. */
function Swatches({ colors }: { colors: ThemeColors }) {
  return (
    <span aria-hidden="true" className="flex overflow-hidden rounded-control border border-line-strong">
      {(["light", "dark"] as const).flatMap((mode) =>
        (["canvas", "panel", "text", "accent"] as const).map((key) => <span key={`${mode}-${key}`} className="h-4 flex-1" style={{ background: paletteOf(colors, mode)[key] }} />),
      )}
    </span>
  );
}

function PresetCard({ preset, name, checked, onChoose }: { preset: ThemePreset; name: string; checked: boolean; onChoose: () => void }) {
  return (
    <label className="relative flex min-w-0 cursor-pointer flex-col gap-2 rounded-surface border border-line bg-surface p-3 has-checked:border-line-strong has-checked:outline has-checked:outline-line-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
      <input type="radio" name={name} className="sr-only" checked={checked} onChange={onChoose} />
      <Swatches colors={preset.colors} />
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1 font-semibold break-anywhere text-fg">
          {preset.name}
          {checked ? <Icon name="check" className="size-4 shrink-0" /> : null}
        </span>
        <span className="text-caption break-anywhere text-fg-muted">{preset.description}</span>
      </span>
    </label>
  );
}

/** Ready-made themes first, then every colour of the theme, light and dark, each with Euno's own picker. */
export function ThemeFields({ colors, mode, onMode, onChange, problems }: { problems: readonly string[]; colors: ThemeColors; mode: ThemeMode; onMode: (mode: ThemeMode) => void; onChange: (colors: ThemeColors) => void }) {
  const name = useId();
  const current = presetOf(colors, THEME_PRESETS);
  const [seen] = useState(colors);
  const palette = paletteOf(colors, mode);
  return (
    <>
      <Section title="Theme" description="Start from a ready-made theme. You can then change any of its colours.">
        <div role="radiogroup" aria-label="Theme" className="grid min-w-0 grid-cols-1 gap-2 tablet:grid-cols-2 wide:grid-cols-3">
          {THEME_PRESETS.map((preset) => (
            <PresetCard key={preset.id} preset={preset} name={name} checked={current?.id === preset.id} onChoose={() => onChange(preset.colors)} />
          ))}
        </div>
        {current === undefined ? <p className="text-caption break-anywhere text-fg-muted">You are using your own colours{presetOf(seen, THEME_PRESETS) === undefined ? "" : ". Choosing a ready-made theme replaces them"}.</p> : null}
      </Section>
      <Section title="Colours" description="Light and dark have their own colours. Hover shades and soft tints follow from these.">
        <Tabs variant="segmented" label="Colours for" value={mode} onValueChange={(id) => onMode(id === "dark" ? "dark" : "light")} items={(["light", "dark"] as const).map((id) => ({ id, label: MODE_LABELS[id] }))} />
        {/* Always on the page, so that a problem that appears is announced. */}
        <div id="theme-problems" role="status" className="flex min-w-0 flex-col gap-1 text-label font-semibold break-anywhere text-error empty:-mt-4">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
        <ul aria-label={`${MODE_LABELS[mode]} colours`} className="grid min-w-0 grid-cols-1 gap-2 wide:grid-cols-2">
          {THEME_KEYS.map((key) => (
            <li key={key} className="min-w-0">
              <ColorPicker
                label={COLOR_LABELS[key]}
                value={palette[key]}
                onChange={(hex) => onChange(withColor(colors, mode, key, hex))}
                changed={colors[mode][key] !== undefined}
                onReset={() => onChange(withColor(colors, mode, key, null))}
              />
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

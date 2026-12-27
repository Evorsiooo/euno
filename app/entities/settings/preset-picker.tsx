import { ChoiceCard } from "../../shared/ui/choice-card";
import type { Preset } from "./useDescribed";

/** The ready-made choices of one group, a card each. `chosen` is `null` when the values match none of them. */
export function PresetPicker({ name, label, presets, chosen, onPick }: { name: string; label: string; presets: readonly Preset[]; chosen: string | null; onPick: (preset: Preset) => void }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">{label}</legend>
      <div className="grid min-w-0 grid-cols-1 gap-2 tablet:grid-cols-2">
        {presets.map((preset) => (
          <ChoiceCard key={preset.id} name={name} title={preset.name} about={preset.about} checked={chosen === preset.id} onChange={() => onPick(preset)} />
        ))}
      </div>
      {chosen === null ? <p className="text-caption text-fg-muted">You are using your own values.</p> : null}
    </fieldset>
  );
}

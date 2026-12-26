import type { Preset } from "./useDescribed";

/** The ready-made choices of one group, one sentence each. `chosen` is `null` when the values match none of them. */
export function PresetPicker({ name, label, presets, chosen, onPick }: { name: string; label: string; presets: readonly Preset[]; chosen: string | null; onPick: (preset: Preset) => void }) {
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="sr-only">{label}</legend>
      {presets.map((preset) => (
        <label key={preset.id} className="flex min-h-touch min-w-0 cursor-pointer items-start gap-3 py-2">
          <input type="radio" name={name} className="mt-1 size-4 shrink-0 accent-ink" checked={chosen === preset.id} onChange={() => onPick(preset)} />
          <span className="min-w-0 break-anywhere">
            <span className="block font-semibold text-fg">{preset.name}</span>
            <span className="block text-caption text-fg-muted">{preset.about}</span>
          </span>
        </label>
      ))}
      {chosen === null ? <p className="text-caption text-fg-muted">You are using your own values.</p> : null}
    </fieldset>
  );
}

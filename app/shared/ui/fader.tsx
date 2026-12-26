import { Slider as BaseSlider } from "@base-ui/react/slider";

export type FaderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  valueText: (value: number) => string;
  disabled?: boolean;
};

/** An upright mixer fader. Keys as on any slider (arrows, Home, End). */
export function Fader({ label, value, min, max, step, onValueChange, valueText, disabled = false }: FaderProps) {
  return (
    <BaseSlider.Root orientation="vertical" value={value} min={min} max={max} step={step} disabled={disabled} onValueChange={(next) => onValueChange(typeof next === "number" ? next : (next[0] ?? min))} className="flex">
      <BaseSlider.Control className="flex h-44 w-touch touch-none justify-center py-2 data-disabled:opacity-50">
        <BaseSlider.Track className="h-full w-1.5 rounded-pill border border-line-strong bg-surface-muted">
          <BaseSlider.Indicator className="rounded-pill bg-fg-muted" />
          <BaseSlider.Thumb aria-label={label} getAriaValueText={(_formatted, at) => valueText(at)} className="h-3.5 w-8 rounded-control border border-line-strong bg-ink shadow-raised has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus" />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

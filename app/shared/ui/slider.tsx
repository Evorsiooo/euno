import { Slider as BaseSlider } from "@base-ui/react/slider";

export type SliderProps = {
  /** Accessible name, for example "Volume". Shown as the label when showLabel is true. */
  label: string;
  showLabel?: boolean;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  /** Friendly spoken value, for example "75 percent". */
  valueText?: (value: number) => string;
  disabled?: boolean;
};

/**
 * Single-value slider (volume, faders). Arrow keys change by one step, Home and End jump to
 * the ends (APG slider). Dragging always has this keyboard alternative.
 */
export function Slider({ label, showLabel = true, value, min, max, step, onValueChange, valueText, disabled }: SliderProps) {
  return (
    <BaseSlider.Root
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(next) => onValueChange(typeof next === "number" ? next : (next[0] ?? min))}
      className="flex min-w-0 flex-col gap-1"
    >
      {showLabel ? (
        <div className="flex min-w-0 items-center justify-between gap-3 text-caption font-semibold">
          <BaseSlider.Label className="min-w-0 break-words text-fg">{label}</BaseSlider.Label>
          <BaseSlider.Value className="tabular-nums text-fg-muted" />
        </div>
      ) : null}
      <BaseSlider.Control className="flex min-h-touch w-full min-w-0 items-center data-disabled:opacity-50">
        <BaseSlider.Track className="h-2 w-full rounded-pill bg-surface-muted border border-line-strong">
          <BaseSlider.Indicator className="rounded-pill bg-accent" />
          <BaseSlider.Thumb
            aria-label={showLabel ? undefined : label}
            getAriaValueText={valueText === undefined ? undefined : (_formatted, thumbValue) => valueText(thumbValue)}
            className="size-6 rounded-pill border border-line-strong bg-surface shadow-raised has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

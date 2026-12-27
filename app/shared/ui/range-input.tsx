import type { Ref } from "react";

export type RangeInputProps = {
  ref?: Ref<HTMLInputElement>;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  valueText: (value: number) => string;
  upright?: boolean;
  disabled?: boolean;
};

/**
 * The browser's own slider, laid unseen over a drawn mixer control: keys and screen readers use it, while fingers and
 * the mouse use the drawing around it. The drawing shows the focus ring (`peer-focus-visible`).
 */
export function RangeInput({ ref, label, value, min, max, step, onValueChange, valueText, upright = false, disabled = false }: RangeInputProps) {
  return (
    <input
      ref={ref}
      type="range"
      aria-label={label}
      aria-orientation={upright ? "vertical" : "horizontal"}
      aria-valuetext={valueText(value)}
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(event) => onValueChange(Number(event.target.value))}
      className="peer pointer-events-none absolute inset-0 m-0 size-full opacity-0"
    />
  );
}

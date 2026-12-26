import { useRef, type KeyboardEvent, type PointerEvent } from "react";

export type KnobProps = {
  /** Accessible name, for example "Low, deck A". */
  label: string;
  /** Short word under the knob. */
  caption: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  valueText: (value: number) => string;
  disabled?: boolean;
};

/** Pixels of dragging that cover the whole range. */
const TRAVEL_PX = 160;
/** The knob turns this far each side of straight up, in degrees. */
const SWEEP = 135;
const PAGE_STEPS = 6;
/** How far a finger goes sideways before it is turning the knob. */
const TOUCH_SLOP_PX = 8;

/**
 * A rotary control, as on a mixer: drag up or right to raise (a finger drags sideways, so scrolling past it changes
 * nothing), double click to go back to the middle (0). The keyboard
 * works as on a slider: arrows by one step, Page keys by several, Home and End to the ends.
 */
export function Knob({ label, caption, value, min, max, step, onValueChange, valueText, disabled = false }: KnobProps) {
  const from = useRef<{ x: number; y: number; value: number } | null>(null);
  const set = (next: number) => {
    const snapped = Math.min(max, Math.max(min, Math.round(next / step) * step));
    if (!disabled && snapped !== value) onValueChange(snapped);
  };
  const keys: Partial<Record<string, number>> = { ArrowUp: value + step, ArrowRight: value + step, ArrowDown: value - step, ArrowLeft: value - step, PageUp: value + step * PAGE_STEPS, PageDown: value - step * PAGE_STEPS, Home: min, End: max };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    set(next);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, y: event.clientY, value };
  };
  const onPointerMove = (event: PointerEvent) => {
    const start = from.current;
    if (start === null) return;
    const across = event.clientX - start.x;
    const touch = event.pointerType === "touch";
    if (touch && Math.abs(across) < TOUCH_SLOP_PX) return;
    set(start.value + ((across + (touch ? 0 : start.y - event.clientY)) / TRAVEL_PX) * (max - min));
  };
  const release = () => {
    from.current = null;
  };
  // Straight up is 0 where the range crosses it, however uneven the two sides are.
  const turn = value >= 0 ? (value / (max || 1)) * SWEEP : -(value / (min || -1)) * SWEEP;
  return (
    <div className="flex min-w-0 flex-col items-center">
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={valueText(value)}
        aria-disabled={disabled || undefined}
        title={`${label}: ${valueText(value)}`}
        className="flex size-touch shrink-0 cursor-ns-resize touch-pan-y items-center justify-center rounded-pill focus-visible:outline-2 focus-visible:outline-focus aria-disabled:cursor-default aria-disabled:opacity-50"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onDoubleClick={() => set(0)}
      >
        <span aria-hidden="true" className="relative size-8 rounded-pill border border-line-strong bg-surface-muted shadow-raised">
          <span className="absolute inset-0" style={{ transform: `rotate(${turn}deg)` }}>
            <span className="absolute top-0.5 left-1/2 h-3 w-0.5 -translate-x-1/2 rounded-pill bg-fg" />
          </span>
        </span>
      </div>
      <span aria-hidden="true" className="text-caption font-semibold text-fg-muted">
        {caption}
      </span>
    </div>
  );
}

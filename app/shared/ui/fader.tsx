import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "./cx";

export type FaderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onValueChange: (value: number) => void;
  valueText: (value: number) => string;
  /** Lies flat, as a crossfader does. */
  flat?: boolean;
  disabled?: boolean;
};

const PAGE_STEPS = 5;

/**
 * A mixer fader, upright or flat. A finger moves it only by its cap, so swiping to scroll the page across it changes
 * nothing; a mouse can also press anywhere on its track. Keys as on any slider (arrows, Page, Home, End).
 */
export function Fader({ label, value, min, max, step, onValueChange, valueText, flat = false, disabled = false }: FaderProps) {
  const track = useRef<HTMLDivElement>(null);
  const holding = useRef(false);
  const set = (next: number) => {
    const snapped = Math.min(max, Math.max(min, Math.round(next / step) * step));
    if (!disabled && snapped !== value) onValueChange(snapped);
  };
  const at = (event: PointerEvent) => {
    const box = track.current?.getBoundingClientRect();
    if (box === undefined) return;
    const share = flat ? (event.clientX - box.left) / box.width : (box.bottom - event.clientY) / box.height;
    set(min + share * (max - min));
  };
  const down = (event: PointerEvent<HTMLDivElement>) => {
    const onCap = (event.target as HTMLElement).closest("[data-cap]") !== null;
    if (disabled || (event.pointerType === "touch" && !onCap)) return;
    holding.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!onCap) at(event);
  };
  const release = () => {
    holding.current = false;
  };
  const keys: Partial<Record<string, number>> = { ArrowUp: value + step, ArrowRight: value + step, ArrowDown: value - step, ArrowLeft: value - step, PageUp: value + step * PAGE_STEPS, PageDown: value - step * PAGE_STEPS, Home: min, End: max };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = keys[event.key];
    if (next === undefined) return;
    event.preventDefault();
    set(next);
  };
  const share = ((value - min) / (max - min || 1)) * 100;
  return (
    <div
      className={cx("flex shrink-0 cursor-pointer select-none", flat ? "h-touch w-full min-w-0 items-center px-4" : "h-44 w-touch justify-center py-2", disabled && "cursor-default opacity-50")}
      onPointerDown={down}
      onPointerMove={(event) => (holding.current ? at(event) : undefined)}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div ref={track} className={cx("relative rounded-pill border border-line-strong bg-surface-muted", flat ? "h-1.5 w-full" : "h-full w-1.5")}>
        <div
          data-cap
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-orientation={flat ? "horizontal" : "vertical"}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={valueText(value)}
          aria-disabled={disabled || undefined}
          onKeyDown={onKeyDown}
          className={cx("absolute touch-none rounded-control border border-line-strong bg-ink shadow-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", flat ? "top-1/2 h-8 w-4 -translate-x-1/2 -translate-y-1/2" : "left-1/2 h-4 w-8 -translate-x-1/2 translate-y-1/2")}
          style={flat ? { left: `${share}%` } : { bottom: `${share}%` }}
        />
      </div>
    </div>
  );
}

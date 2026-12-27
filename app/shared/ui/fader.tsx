import { useRef, type PointerEvent } from "react";
import { cx } from "./cx";
import { RangeInput } from "./range-input";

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

/**
 * A mixer fader, upright or flat. A finger moves it only by its cap, so swiping to scroll the page across it changes
 * nothing; a mouse can also press anywhere on its track. Keys and screen readers get the browser's own slider.
 */
export function Fader({ label, value, min, max, step, onValueChange, valueText, flat = false, disabled = false }: FaderProps) {
  const track = useRef<HTMLDivElement>(null);
  const holding = useRef(false);
  const input = useRef<HTMLInputElement>(null);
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
    if (disabled || event.button !== 0 || (event.pointerType === "touch" && !onCap)) return;
    holding.current = true;
    // As on a real slider, the arrow keys carry on from where the mouse left it.
    if (event.pointerType !== "touch") {
      event.preventDefault();
      input.current?.focus({ preventScroll: true });
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!onCap) at(event);
  };
  const release = () => {
    holding.current = false;
  };
  const share = ((value - min) / (max - min || 1)) * 100;
  return (
    <div
      className={cx("relative flex shrink-0 cursor-pointer select-none", flat ? "h-touch w-full min-w-0 items-center px-6" : "h-36 w-touch justify-center py-6", disabled && "cursor-default opacity-50")}
      onPointerDown={down}
      data-fader={flat ? "flat" : "upright"}
      // A flat fader goes back to the middle, as the knobs do.
      onDoubleClick={flat ? () => set(0) : undefined}
      onPointerMove={(event) => (holding.current ? at(event) : undefined)}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <RangeInput ref={input} label={label} value={value} min={min} max={max} step={step} valueText={valueText} disabled={disabled} upright={!flat} onValueChange={set} />
      <div ref={track} aria-hidden="true" className={cx("relative rounded-pill border border-line-strong bg-surface-muted peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-focus", flat ? "h-1.5 w-full" : "h-full w-1.5")}>
        {/* A finger-sized area to take hold of, round a smaller drawn cap. */}
        <div data-cap className={cx("absolute flex size-12 touch-none items-center justify-center", flat ? "top-1/2 -translate-x-1/2 -translate-y-1/2" : "left-1/2 -translate-x-1/2 translate-y-1/2")} style={flat ? { left: `${share}%` } : { bottom: `${share}%` }}>
          <span className={cx("rounded-control border border-line-strong bg-ink shadow-raised", flat ? "h-8 w-4" : "h-4 w-8")} />
        </div>
      </div>
    </div>
  );
}

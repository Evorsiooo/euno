import { Popover } from "@base-ui/react/popover";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { THEME_HEX, hexToHsv, hsvToHex, type Hsv } from "../../../core";
import { Button } from "./button";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Where the pointer is inside the element, 0 to 1 each way. */
function placeIn(event: PointerEvent<HTMLElement>): { readonly x: number; readonly y: number } {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], PageUp: [0, 10], PageDown: [0, -10], Home: [-360, 0], End: [360, 0] };

type AreaProps = {
  label: string;
  valueText: string;
  now: number;
  max: number;
  /** Where the handle stands, 0 to 1 from the left and from the top. */
  x: number;
  y: number;
  background: string;
  fill: string;
  className: string;
  onPlace: (x: number, y: number) => void;
  onStep: (right: number, up: number) => void;
};

/** A surface with a handle, moved by dragging or with the arrow keys (Shift for bigger steps). */
function Area({ label, valueText, now, max, x, y, background, fill, className, onPlace, onStep }: AreaProps) {
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const at = placeIn(event);
    onPlace(at.x, at.y);
  };
  const key = (event: KeyboardEvent) => {
    const arrow = ARROWS[event.key];
    if (arrow === undefined) return;
    event.preventDefault();
    const size = event.shiftKey ? 10 : 1;
    onStep(arrow[0] * size, arrow[1] * size);
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={now}
      aria-valuetext={valueText}
      className={`relative touch-none rounded-control border border-line ${className}`}
      style={{ background }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.focus();
        move(event);
      }}
      onPointerMove={move}
      onKeyDown={key}
    >
      <span aria-hidden="true" className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-pill border-2 border-surface shadow-overlay outline outline-fg" style={{ left: `${x * 100}%`, top: `${y * 100}%`, background: fill }} />
    </div>
  );
}

const percent = (value: number) => Math.round(value * 100);

function Panel({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  // Kept beside the hex: grey and black have no hue of their own, and the handle must not jump while dragging.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [typed, setTyped] = useState<string | null>(null);
  const id = useId();
  const current = hsvToHex(hsv) === value ? hsv : hexToHsv(value);
  const pick = (next: Hsv) => {
    setHsv(next);
    setTyped(null);
    onChange(hsvToHex(next));
  };
  const hue = (h: number) => pick({ ...current, h: Math.min(359, Math.max(0, Math.round(h))) });
  const type = (text: string) => {
    setTyped(text);
    const hex = `#${text.trim().replace(/^#/, "").toLowerCase()}`;
    if (!THEME_HEX.test(hex)) return;
    setHsv(hexToHsv(hex));
    onChange(hex);
  };
  const bad = typed !== null && !THEME_HEX.test(`#${typed.trim().replace(/^#/, "").toLowerCase()}`);
  const pure = (h: number) => hsvToHex({ h, s: 1, v: 1 });
  const white = hsvToHex({ h: 0, s: 0, v: 1 });
  const black = hsvToHex({ h: 0, s: 0, v: 0 });
  return (
    <div className="flex w-60 max-w-full flex-col gap-3">
      <Area
        label={`${label}: strength and brightness`}
        valueText={`Strength ${percent(current.s)} percent, brightness ${percent(current.v)} percent`}
        now={percent(current.s)}
        max={100}
        x={current.s}
        y={1 - current.v}
        fill={value}
        background={`linear-gradient(to top, ${black}, transparent), linear-gradient(to right, ${white}, ${pure(current.h)})`}
        className="h-40"
        onPlace={(x, y) => pick({ h: current.h, s: x, v: 1 - y })}
        onStep={(right, up) => pick({ h: current.h, s: clamp(current.s + right / 100), v: clamp(current.v + up / 100) })}
      />
      <Area
        label={`${label}: hue`}
        valueText={`${Math.round(current.h)} degrees`}
        now={Math.round(current.h)}
        max={359}
        x={current.h / 360}
        y={0.5}
        fill={pure(current.h)}
        background={`linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360].map(pure).join(", ")})`}
        className="h-4"
        onPlace={(x) => hue(x * 360)}
        onStep={(right, up) => hue(current.h + right + up)}
      />
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} className="text-label font-semibold text-fg">
          Hex code
        </label>
        <input
          id={id}
          value={typed ?? value}
          onChange={(event) => type(event.target.value)}
          onBlur={() => setTyped(null)}
          // Enter here sets the colour; it must not save the whole page.
          onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
          aria-invalid={bad}
          maxLength={7}
          autoCapitalize="none"
          spellCheck={false}
          className="min-h-touch w-full min-w-0 field-box rounded-control border border-edge bg-surface px-2.5 font-mono text-body text-fg aria-invalid:border-error"
        />
      </div>
    </div>
  );
}

/** One colour of a theme: a button that shows it, opening Euno's own picker (square, hue strip and hex box). */
export function ColorPicker({ label, value, onChange, onReset, changed }: { label: string; value: string; onChange: (hex: string) => void; onReset: () => void; changed: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Popover.Root>
      <Popover.Trigger ref={trigger} aria-label={`${label}: ${value}. Change`} className="flex min-h-touch w-full min-w-0 items-center gap-2 rounded-control border border-edge bg-control px-2 text-left hover:bg-control-hover">
        <span aria-hidden="true" className="size-6 shrink-0 rounded-control border border-line-strong" style={{ background: value }} />
        <span className="min-w-0 flex-1 font-semibold break-anywhere text-fg">{label}</span>
        <span aria-hidden="true" className="shrink-0 font-mono text-caption text-fg-muted">
          {value}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} collisionPadding={8} className="z-5">
          <Popover.Popup aria-label={`${label} colour`} className="flex max-w-full flex-col gap-3 rounded-surface border border-line bg-surface p-3 shadow-overlay motion-fade data-starting-style:opacity-0 data-ending-style:opacity-0">
            <Panel label={label} value={value} onChange={onChange} />
            {/* Stays in place when there is nothing to undo, so focus is not lost on pressing it. */}
            <Button variant="secondary" onClick={onReset} disabled={!changed} focusableWhenDisabled>
              Use the built-in colour
            </Button>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

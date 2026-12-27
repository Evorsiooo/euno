import { useRef, useState, type PointerEvent } from "react";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import type { DeskTrack } from "../../../../entities/desk/deskMix";
import { RangeInput } from "../../../../shared/ui/range-input";
import { clockText, studioDesk, useStudioDesk } from "../../model/show";
import { useFrames } from "../../model/useFrames";
import { BandColours, canvasPaint, drawBands, drawMark, useWaveform } from "./waveform";

/**
 * The whole track of a deck at a glance, and the way to move in it: press or drag and let go, or the arrow keys. The
 * deck moves on letting go, so listeners hear one jump, and a swipe that scrolls the page moves nothing.
 */
export function Overview({ id, track, position }: { id: StudioDeckId; track: DeskTrack; position: number }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const wave = useWaveform(track);
  const canvas = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const hot = deck.trackId === null ? undefined : view.hot[deck.trackId];
  const pressed = useRef(false);
  const [aim, setAim] = useState<number | null>(null);
  const shown = aim ?? position;
  const length = Math.max(1, track.durationMs);

  useFrames(() => {
    const paint = canvasPaint(canvas.current);
    if (paint === null) return;
    const x = (ms: number) => Math.min(paint.width - 3, Math.round((ms / length) * paint.width));
    if (wave) {
      const per = wave.low.length / paint.width;
      drawBands(paint, probe, wave, (column) => [column * per, (column + 1) * per], x(position), 0.35);
    }
    if (deck.cueMs !== null) drawMark(paint, x(deck.cueMs), "--color-warn", "C");
    hot?.forEach((ms, slot) => (ms === null ? undefined : drawMark(paint, x(ms), "--color-accent", String(slot + 1))));
  }, false);

  const under = (event: PointerEvent<HTMLDivElement>): number => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * track.durationMs;
  };
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    pressed.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    setAim(under(event));
  };
  const release = (event: PointerEvent<HTMLDivElement>, keep: boolean) => {
    if (keep && pressed.current) studioDesk.jump(id, under(event));
    pressed.current = false;
    setAim(null);
  };
  const seconds = Math.round(shown / 1_000);
  return (
    <div
      className="relative h-touch w-full min-w-0 cursor-pointer touch-pan-y rounded-control border border-line bg-canvas has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
      onPointerDown={down}
      onPointerMove={(event) => (pressed.current ? setAim(under(event)) : undefined)}
      onPointerUp={(event) => release(event, true)}
      onPointerCancel={(event) => release(event, false)}
      onLostPointerCapture={() => {
        pressed.current = false;
        setAim(null);
      }}
    >
      <RangeInput label={`Position, deck ${id}`} value={seconds} min={0} max={Math.max(1, Math.round(length / 1_000))} step={1} valueText={(s) => clockText(s * 1_000)} onValueChange={(s) => studioDesk.seek(id, s * 1_000)} />
      <BandColours at={probe} />
      <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />
      <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-fg" style={{ left: `${Math.min(100, (shown / length) * 100)}%` }} />
    </div>
  );
}

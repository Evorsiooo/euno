import { Slider as BaseSlider } from "@base-ui/react/slider";
import { useRef } from "react";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import type { DeskTrack } from "../../../../entities/desk/deskMix";
import { clockText, studioDesk, useStudioDesk } from "../../model/show";
import { useFrames } from "../../model/useFrames";
import { BandColours, canvasPaint, drawBands, useWaveform } from "./waveform";

/** The whole track of a deck at a glance, and the way to move in it by pressing, dragging or the arrow keys. */
export function Overview({ id, track, position }: { id: StudioDeckId; track: DeskTrack; position: number }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const wave = useWaveform(track);
  const canvas = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const hot = deck.trackId === null ? undefined : view.hot[deck.trackId];

  useFrames(() => {
    const paint = canvasPaint(canvas.current);
    if (paint === null) return;
    const { context, width, height } = paint;
    const x = (ms: number) => Math.round((ms / Math.max(1, track.durationMs)) * width);
    const at = x(position);
    if (wave) {
      const per = wave.low.length / width;
      drawBands(paint, probe, wave, (column) => [column * per, (column + 1) * per], (column) => (column < at ? 0.35 : 1));
    }
    const mark = (left: number, colour: string) => {
      context.fillStyle = paint.colour(colour);
      context.fillRect(Math.min(width - 3, left), 0, 3, height);
    };
    if (deck.cueMs !== null) mark(x(deck.cueMs), "--color-warn");
    for (const ms of hot ?? []) if (ms !== null) mark(x(ms), "--color-synced");
  }, false);

  return (
    <BaseSlider.Root
      value={Math.round(position / 1_000)}
      min={0}
      max={Math.max(1, Math.round(track.durationMs / 1_000))}
      step={1}
      onValueChange={(next) => studioDesk.seek(id, (typeof next === "number" ? next : (next[0] ?? 0)) * 1_000)}
      className="min-w-0"
    >
      <BandColours at={probe} />
      <BaseSlider.Control className="relative flex h-touch w-full min-w-0 touch-none items-center rounded-control border border-line bg-canvas">
        <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />
        <BaseSlider.Track className="h-full w-full">
          <BaseSlider.Thumb aria-label={`Position, deck ${id}`} getAriaValueText={(_formatted, seconds) => clockText(seconds * 1_000)} className="h-full w-0.5 bg-fg has-focus-visible:outline-2 has-focus-visible:outline-focus" />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

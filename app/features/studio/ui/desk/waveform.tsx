import { useEffect, useRef, useState, type RefObject } from "react";
import { studioDeckPositionAt } from "../../../../../core/studio/snapshot";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { screenTimings } from "../../../../entities/station/timings";
import type { DeskTrack } from "../../../../entities/desk/deskMix";
import { studioDesk, useStudioDesk } from "../../model/show";
import { useFrames } from "../../model/useFrames";
import { SLICES_PER_SECOND, waveformOf, type Waveform } from "../../model/waveform";

/** Seconds of the track shown across the scrolling waveform. */
const WINDOW_SECONDS = 12;
const BANDS = ["low", "mid", "high"] as const;

/** The waveform of a deck's track: undefined while it is read, null when there is none to show. */
export function useWaveform(track: DeskTrack | undefined): Waveform | null | undefined {
  const url = track !== undefined && track.durationMs <= screenTimings().deskWaveformMaxMs ? track.url : undefined;
  const [read, setRead] = useState<{ url: string; wave: Waveform | null }>();
  useEffect(() => {
    if (url === undefined) return undefined;
    let gone = false;
    void waveformOf(url).then((wave) => {
      if (!gone) setRead({ url, wave });
    });
    return () => {
      gone = true;
    };
  }, [url]);
  if (url === undefined) return null;
  return read?.url === url ? read.wave : undefined;
}

/** Where a deck is now, in ms, never past the end of its track. */
export function deckNow(id: StudioDeckId): number {
  const { state, tracks } = studioDesk.view();
  const deck = state.decks[id];
  const length = deck.trackId === null ? 0 : (tracks[deck.trackId]?.durationMs ?? 0);
  return Math.min(studioDeckPositionAt(deck, Date.now()), length);
}

/** A canvas as sharp as the screen, cleared, with the theme's colours read from it. */
export function canvasPaint(canvas: HTMLCanvasElement | null): { context: CanvasRenderingContext2D; width: number; height: number; colour: (name: string) => string } | null {
  const context = canvas?.getContext("2d") ?? null;
  if (canvas === null || context === null) return null;
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  context.clearRect(0, 0, width, height);
  const styles = getComputedStyle(canvas);
  return { context, width, height, colour: (name) => styles.getPropertyValue(name).trim() };
}

/** One upright bar per pixel column, the three bands drawn over each other from the middle. `slice` says which slice a column shows. */
export function drawBands(paint: NonNullable<ReturnType<typeof canvasPaint>>, probe: RefObject<HTMLElement | null>, wave: Waveform, slice: (x: number) => readonly [number, number], alpha: (x: number) => number): void {
  const { context, width, height } = paint;
  const colours = BANDS.map((band) => {
    const node = probe.current?.querySelector(`[data-band="${band}"]`);
    return node === null || node === undefined ? "" : getComputedStyle(node).color;
  });
  BANDS.forEach((band, which) => {
    const values = wave[band];
    context.fillStyle = colours[which] ?? "";
    for (let x = 0; x < width; x += 1) {
      const [start, end] = slice(x);
      let top = 0;
      for (let i = Math.max(0, Math.floor(start)); i < Math.min(values.length, Math.max(end, start + 1)); i += 1) top = Math.max(top, values[i] ?? 0);
      if (top === 0) continue;
      const tall = (top / 255) * height * (which === 0 ? 1 : which === 1 ? 0.75 : 0.5);
      context.globalAlpha = alpha(x);
      context.fillRect(x, (height - tall) / 2, 1, tall);
    }
  });
  context.globalAlpha = 1;
}

/** Hidden spans that carry the three band colours, so a canvas can use the theme's own. */
export function BandColours({ at }: { at: RefObject<HTMLSpanElement | null> }) {
  return (
    <span ref={at} aria-hidden="true" className="hidden">
      <span data-band="low" className="text-wave-low" />
      <span data-band="mid" className="text-wave-mid" />
      <span data-band="high" className="text-wave-high" />
    </span>
  );
}

/** A faint line on each beat in view, where the track's tempo is known. */
function drawBeats(track: DeskTrack, fromMs: number, toMs: number, mark: (ms: number, colour: string, wide: number) => void, context: CanvasRenderingContext2D): void {
  if (!track.bpm) return;
  const beat = 60_000 / track.bpm;
  const first = track.beatOffsetMs ?? 0;
  context.globalAlpha = 0.35;
  for (let ms = first + Math.ceil((Math.max(0, fromMs) - first) / beat) * beat; ms < Math.min(track.durationMs, toMs); ms += beat) mark(ms, "--color-fg-muted", 1);
  context.globalAlpha = 1;
}

/** One deck's scrolling waveform: the playing point stands in the middle and the track runs under it. */
export function ScrollingWave({ id }: { id: StudioDeckId }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const track = deck.trackId === null ? undefined : view.tracks[deck.trackId];
  const wave = useWaveform(track);
  const canvas = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const hot = deck.trackId === null ? undefined : view.hot[deck.trackId];

  useFrames(() => {
    const paint = canvasPaint(canvas.current);
    if (paint === null || track === undefined) return;
    const { context, width, height } = paint;
    const now = deckNow(id);
    const msPerPx = (WINDOW_SECONDS * 1_000) / width;
    const msAt = (x: number) => now + (x - width / 2) * msPerPx;
    const xAt = (ms: number) => Math.round(width / 2 + (ms - now) / msPerPx);
    const mark = (ms: number, colour: string, wide: number) => {
      context.fillStyle = paint.colour(colour);
      context.fillRect(xAt(ms), 0, wide, height);
    };
    drawBeats(track, msAt(0), msAt(width), mark, context);
    if (wave) {
      const slicesPerMs = SLICES_PER_SECOND / 1_000;
      drawBands(paint, probe, wave, (x) => [msAt(x) * slicesPerMs, msAt(x + 1) * slicesPerMs], (x) => (x < width / 2 ? 0.45 : 1));
    } else {
      // No picture: the line still shows where the track starts and ends.
      context.fillStyle = paint.colour("--color-line-strong");
      context.fillRect(Math.max(0, xAt(0)), height / 2, Math.min(width, xAt(track.durationMs)) - Math.max(0, xAt(0)), 2);
    }
    if (deck.cueMs !== null) mark(deck.cueMs, "--color-warn", 3);
    for (const at of hot ?? []) if (at !== null) mark(at, "--color-synced", 3);
    mark(now, "--color-fg", 2);
  }, deck.playing);

  return (
    <div className="relative min-w-0">
      <BandColours at={probe} />
      <canvas ref={canvas} aria-hidden="true" className="desk-wave block h-14 w-full" />
      <span aria-hidden="true" className="absolute top-1 left-1 rounded-control bg-surface px-1.5 text-caption font-semibold text-fg-muted">
        {wave === undefined ? `${id} · reading` : id}
      </span>
    </div>
  );
}

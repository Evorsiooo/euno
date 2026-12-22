import { computeLoudnessAdjustment } from "../../../../core/automix/loudness";
import { DEFAULT_EQ_MAX_DB, DEFAULT_EQ_MIN_DB } from "../../../../core/studio/mixerGraph";
import type { StudioDeckId } from "../../../../core/studio/protocolTypes";
import { Button } from "../../../shared/ui/button";
import { Slider } from "../../../shared/ui/slider";
import { Panel } from "../../../shared/ui/workspace";
import type { Fader } from "../model/desk";
import type { FoundTrack } from "../model/queueApi";
import { clockText, studioDesk, useOthersInRoom, useStudioDesk } from "../model/show";
import { studioSettings } from "../model/studioSettings";
import { LoadPanel } from "./add-panel";

const EQ: readonly (readonly [Exclude<Fader, "gain">, string])[] = [["low", "Low"], ["mid", "Mid"], ["high", "High"]];
/** The deck's own level: it can be turned well down and a little up. */
const GAIN_DB = { min: -40, max: 6 } as const;

const db = (value: number) => `${value > 0 ? "+" : ""}${value} dB`;

/** One deck: what is on it, where it is, and its controls. */
function Deck({ id }: { id: StudioDeckId }) {
  const view = useStudioDesk();
  const deck = view.state.decks[id];
  const track = deck.trackId === null ? undefined : view.tracks[deck.trackId];
  if (track === undefined) {
    return (
      <Panel title={`Deck ${id}`}>
        <p className="text-fg-muted">Load a track</p>
      </Panel>
    );
  }
  const position = view.positions[id];
  const playing = deck.playing && position < track.durationMs;
  const eq = { low: deck.eq.lowDb, mid: deck.eq.midDb, high: deck.eq.highDb };
  return (
    <Panel title={`Deck ${id}`}>
      <p className="min-w-0 break-anywhere">
        <span className="font-semibold">{track.title}</span>
        {track.artist === "" ? null : <span className="text-fg-muted"> · {track.artist}</span>}
      </p>
      <p className="text-caption text-fg-muted tabular-nums">
        {clockText(position)} played, {clockText(Math.max(0, track.durationMs - position))} left
      </p>
      <Slider label={`Position, deck ${id}`} showLabel={false} value={Math.round(position / 1_000)} min={0} max={Math.max(1, Math.round(track.durationMs / 1_000))} step={1} valueText={(s) => clockText(s * 1_000)} onValueChange={(s) => studioDesk.seek(id, s * 1_000)} />
      <div className="flex min-w-0 flex-wrap gap-2">
        <Button variant="primary" aria-label={`${playing ? "Pause" : "Play"} deck ${id}`} onClick={() => studioDesk.toggle(id)}>
          {playing ? "Pause" : "Play"}
        </Button>
        <Button aria-label={`Back to cue, deck ${id}`} onClick={() => studioDesk.toCue(id)}>
          Back to cue
        </Button>
        <Button aria-label={`Set cue, deck ${id}`} onClick={() => studioDesk.setCue(id)}>
          Set cue
        </Button>
        <Button aria-label={`Headphones only, deck ${id}`} aria-pressed={deck.pfl} variant={deck.pfl ? "strong" : "secondary"} onClick={() => studioDesk.cueDeck(id)}>
          Headphones
        </Button>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-1 desktop:grid-cols-4">
        <Slider label={`Level, ${id}`} value={deck.gainDb} min={GAIN_DB.min} max={GAIN_DB.max} step={1} valueText={db} onValueChange={(value) => studioDesk.fade(id, "gain", value)} />
        {EQ.map(([band, name]) => (
          <Slider key={band} label={`${name}, ${id}`} value={eq[band]} min={DEFAULT_EQ_MIN_DB} max={DEFAULT_EQ_MAX_DB} step={1} valueText={db} onValueChange={(value) => studioDesk.fade(id, band, value)} />
        ))}
      </div>
    </Panel>
  );
}

function Crossfader() {
  const { state } = useStudioDesk();
  const at = Math.round(state.crossfader.position * 100);
  const end = (label: string, to: number) => (
    <Button className="min-w-0 whitespace-nowrap" onClick={() => studioDesk.crossfade(to)}>
      {label}
    </Button>
  );
  return (
    <section aria-label="Crossfader" className="flex min-w-0 flex-col gap-1 border-t border-line p-3 desktop:px-4">
      <Slider label="Crossfader, from deck A to deck B" showLabel={false} value={at} min={-100} max={100} step={5} valueText={(v) => (v === 0 ? "Middle" : `${Math.abs(v)}% to deck ${v < 0 ? "A" : "B"}`)} onValueChange={(v) => studioDesk.crossfade(v / 100)} />
      <div className="grid min-w-0 grid-cols-3 gap-1">
        {end("Deck A", -1)}
        {end("Middle", 0)}
        {end("Deck B", 1)}
      </div>
    </section>
  );
}

/** The two decks and the crossfader between them. */
export function Decks() {
  const company = useOthersInRoom();
  return (
    <>
      <p className="border-b border-line p-3 text-caption text-fg-muted tablet:hidden">DJ desk works best on a larger screen.</p>
      <p className="border-b border-line p-3 text-caption text-fg-muted desktop:px-4">{company ? "Listeners hear the desk a few seconds after you do. While others are on with you, your voices are not held back to match." : "Listeners hear the desk, and your voice, a few seconds after you do."}</p>
      <Deck id="A" />
      <Crossfader />
      <Deck id="B" />
    </>
  );
}

function load(deck: StudioDeckId, track: FoundTrack & { readonly url: string }): void {
  const { gainDb } = computeLoudnessAdjustment({ ...studioSettings().loudness, integratedLufs: track.integratedLufs });
  studioDesk.load(deck, track.id, { url: track.url, title: track.title, artist: track.artist, durationMs: track.durationMs ?? 0, gainDb }, track.cueInMs);
}

export function DeskLibrary() {
  return <LoadPanel onLoad={load} />;
}

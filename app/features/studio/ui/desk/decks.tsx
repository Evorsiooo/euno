import { computeLoudnessAdjustment } from "../../../../../core/automix/loudness";
import type { StudioDeckId } from "../../../../../core/studio/protocolTypes";
import { useSyncExternalStore } from "react";
import type { FoundTrack } from "../../model/queueApi";
import { studioDesk, useOthersInRoom } from "../../model/show";
import { studioSettings } from "../../model/studioSettings";
import { LoadPanel } from "../add-panel";
import { Deck } from "./deck";
import { LibraryTable } from "./library";
import { Mixer } from "./mixer";
import { ScrollingWave } from "./waveform";
import "./desk.css";

/** The tracks the Library last showed, so a row dropped on a deck can be found by its id. */
const shown = new Map<string, FoundTrack>();

function load(deck: StudioDeckId, track: FoundTrack): void {
  if (track.url === null) return;
  const { gainDb } = computeLoudnessAdjustment({ ...studioSettings().loudness, integratedLufs: track.integratedLufs });
  studioDesk.load(deck, track.id, { url: track.url, title: track.title, artist: track.artist, durationMs: track.durationMs ?? 0, gainDb, bpm: track.bpm, beatOffsetMs: track.beatOffsetMs, coverUrl: track.coverUrl }, track.cueInMs);
}

/** A deck that listeners are hearing keeps its track until it is paused or has run out. */
function isPlaying(deck: StudioDeckId): boolean {
  const { state, tracks, positions } = studioDesk.view();
  const { playing, trackId } = state.decks[deck];
  return playing && trackId !== null && positions[deck] < (tracks[trackId]?.durationMs ?? 0);
}

function useDeskPlaying(): string {
  return useSyncExternalStore(studioDesk.subscribe, () => (isPlaying("A") ? "A" : "") + (isPlaying("B") ? "B" : ""));
}

const drop = (deck: StudioDeckId, trackId: string): void => {
  if (isPlaying(deck)) return;
  const track = shown.get(trackId);
  if (track !== undefined) load(deck, track);
};

/** Both waveforms across the top, then a deck each side of the mixer. */
export function Decks() {
  const company = useOthersInRoom();
  return (
    <div className="desk-top @container/desk flex min-w-0 flex-col gap-1 p-2">
      <p className="text-caption text-fg-muted tablet:hidden">DJ desk works best on a larger screen.</p>
      <div className="flex min-w-0 flex-col divide-y divide-line overflow-hidden rounded-surface border border-line bg-surface">
        <ScrollingWave id="A" />
        <ScrollingWave id="B" />
      </div>
      <div className="desk-board">
        <Deck id="A" onDrop={drop} />
        <Mixer />
        <Deck id="B" onDrop={drop} />
      </div>
      <p className="desk-delay text-caption text-fg-muted">{company ? "Listeners hear the desk a few seconds after you do. While others are on with you, your voices are not held back to match." : "Listeners hear the desk, and your voice, a few seconds after you do."}</p>
    </div>
  );
}

export function DeskLibrary() {
  // Only which decks play, so the table is not drawn again as they move along.
  const playing = useDeskPlaying();
  const busy = { A: playing.includes("A"), B: playing.includes("B") };
  return (
    <LoadPanel
      list={(tracks, said) => {
        shown.clear();
        for (const track of tracks) shown.set(track.id, track);
        return (
          <>
          <LibraryTable
            tracks={tracks}
            busy={busy}
            load={(deck, track) => {
              load(deck, track);
              said(`"${track.title}" is on deck ${deck}.`);
            }}
          />
          {busy.A || busy.B ? <p className="text-caption text-fg-muted">A playing deck cannot be loaded. Pause it first.</p> : null}
          </>
        );
      }}
    />
  );
}

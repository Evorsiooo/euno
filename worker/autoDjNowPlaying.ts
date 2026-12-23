import { onAirItem, playableItems, type AutoDjState } from "../core";
import type { NowPlayingSnapshot } from "../platform/contracts";
import type { AutoDjDeps } from "./autoDj";

type Deps = Pick<AutoDjDeps, "nowPlaying" | "covers">;

function snapshotOf(state: AutoDjState, now: number): NowPlayingSnapshot {
  const current = onAirItem({ ...state, items: playableItems(state) }, now);
  // Paused by a live DJ: no track, but the station has not gone off air.
  if (current === null) return { mode: state.pausedAtUtcMs === undefined ? "offline" : "auto_dj", track: null, voiceLive: false };
  const track = current.hidden
    ? null
    : { title: current.title, artist: current.artist, album: current.album, durationMs: current.item.durationMs, startedAtUtcMs: current.item.startUtcMs };
  return { mode: "auto_dj", track, voiceLive: false };
}

/** Writes the now-playing row when what is on air changed. A live show's row belongs to the studio and is left alone. */
export async function publish(deps: Deps, channelId: string, state: AutoDjState, now: number): Promise<void> {
  // The Auto-DJ never ran on this channel, so it has nothing to say about it.
  if (state.items.length === 0) return;
  const stored = await deps.nowPlaying.read(channelId);
  if (stored?.snapshot.mode === "live") return;
  const next = snapshotOf(state, now);
  if (stored !== null && JSON.stringify(withoutCover(stored.snapshot)) === JSON.stringify(next)) return;
  // Conditional: a show that went live since the read above keeps its row.
  await deps.nowPlaying.writeUnlessLive(channelId, await withCover(deps, state, next, now), now);
}

/** The cover is looked up only when the track changes, so it is left out of the "did it change" question. */
function withoutCover(snapshot: NowPlayingSnapshot): NowPlayingSnapshot {
  if (snapshot.track === null) return snapshot;
  const { title, artist, album, durationMs, startedAtUtcMs } = snapshot.track;
  return { mode: snapshot.mode, track: { title, artist, album, durationMs, startedAtUtcMs }, voiceLive: snapshot.voiceLive };
}

async function withCover(deps: Deps, state: AutoDjState, snapshot: NowPlayingSnapshot, now: number): Promise<NowPlayingSnapshot> {
  const trackId = onAirItem({ ...state, items: playableItems(state) }, now)?.item.trackId;
  if (snapshot.track === null || trackId === undefined) return snapshot;
  // A missing picture never stops the music.
  const coverUrl = (await deps.covers?.([trackId]).catch(() => undefined))?.get(trackId);
  return coverUrl === undefined ? snapshot : { ...snapshot, track: { ...snapshot.track, coverUrl } };
}

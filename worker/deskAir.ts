import { heardOnDesk, type DeskHeard } from "../core/studio/deskHeard";
import type { StudioSnapshot } from "../core/studio/snapshot";
import type { NowPlayingSnapshot, Track } from "../platform/contracts";
import type { AppServices } from "./app";
import type { PlayHistory } from "./history";
import type { LibraryRuntime } from "./routes/library";
import type { StudioSyncOutcome } from "./routes/studio";
import type { DeskAir, DeskChange } from "./routes/studioNotes";

export interface DeskAirDeps {
  readonly library: Pick<LibraryRuntime, "track" | "coverUrls">;
  readonly history: Pick<PlayHistory, "record" | "dropUnheard">;
  readonly sync: (channelId: string) => Promise<StudioSyncOutcome | undefined>;
  readonly name: (userId: string) => Promise<string>;
  readonly now: () => number;
}

/** The tracks on the decks of these desks, by id. */
async function onDecks(deps: DeskAirDeps, ...snapshots: readonly StudioSnapshot[]): Promise<ReadonlyMap<string, Track>> {
  const ids = [...new Set(snapshots.flatMap(({ decks }) => [decks.A.trackId, decks.B.trackId]).filter((id) => id !== null))];
  const found = await Promise.all(ids.map(async (id) => (await deps.library.track?.(id)) ?? null));
  return new Map(found.flatMap((track) => (track === null ? [] : [[track.id, track] as const])));
}

const heard = (snapshot: StudioSnapshot, atUtcMs: number, tracks: ReadonlyMap<string, Track>): DeskHeard | null =>
  heardOnDesk(snapshot, atUtcMs, new Map([...tracks].map(([id, track]) => [id, track.durationMs])));

async function changed(deps: DeskAirDeps, { channelId, userId, before, after }: DeskChange): Promise<void> {
  // When listeners hear the change: the desk runs ahead of them.
  const atUtcMs = after.asOfUtcMs;
  const tracks = await onDecks(deps, before, after);
  // What the desk covered since the command before this one: the Auto-DJ songs noted for that time were not heard.
  const since = heard(before, before.asOfUtcMs, tracks);
  if (since !== null) await deps.history.dropUnheard(channelId, before.asOfUtcMs, Math.min(atUtcMs, since.endsAtUtcMs));
  const next = heard(after, atUtcMs, tracks);
  const track = next === null ? undefined : tracks.get(next.trackId);
  if (next === null || track === undefined || heard(before, atUtcMs, tracks)?.trackId === next.trackId) return;
  await deps.history.record(channelId, [
    { startedAtUtcMs: atUtcMs, trackId: track.id, title: track.title, artist: track.artist, durationMs: track.durationMs, isJingle: false, djName: (await deps.name(userId)) || "DJ" },
  ]);
}

async function nowPlaying(deps: DeskAirDeps, channelId: string) {
  const show = await deps.sync(channelId);
  if (show?.status !== "ok" || !show.live) return null;
  // A change already sent is shown at once, so the title never flickers while listeners catch up with the desk.
  const at = Math.max(deps.now(), show.snapshot.asOfUtcMs);
  const tracks = await onDecks(deps, show.snapshot);
  const on = heard(show.snapshot, at, tracks);
  const track = on === null ? undefined : tracks.get(on.trackId);
  if (on === null || track === undefined) return null;
  const coverUrl = (await deps.library.coverUrls?.([track.id]).catch(() => undefined))?.get(track.id) ?? null;
  const snapshot: NowPlayingSnapshot = { mode: "live", track: { title: track.title, artist: track.artist, album: "", durationMs: track.durationMs, startedAtUtcMs: on.startedAtUtcMs, coverUrl }, voiceLive: false };
  return { snapshot, updatedAtUtcMs: show.snapshot.asOfUtcMs };
}

const failed = (error: unknown): null => {
  console.error(JSON.stringify({ event: "desk_air_error", error: error instanceof Error ? error.message : "unknown_error" }));
  return null;
};

export function makeDeskAir(deps: DeskAirDeps): DeskAir {
  return {
    changed: async (change) => {
      await changed(deps, change).catch(failed);
    },
    nowPlaying: (channelId) => nowPlaying(deps, channelId).catch(failed),
  };
}

/** Wires the desk to the Library, the history and the studio sessions. */
export function createDeskAir(services: AppServices, library: LibraryRuntime, history: PlayHistory, name: DeskAirDeps["name"]): DeskAir {
  return makeDeskAir({ library, history, name, sync: async (channelId) => services.studioSessions?.sync(channelId), now: () => Date.now() });
}

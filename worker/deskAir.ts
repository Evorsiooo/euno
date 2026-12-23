import { logError } from "./http/log";
import { heardOnDesk, type DeskHeard } from "../core/studio/deskHeard";
import type { StudioSnapshot } from "../core/studio/snapshot";
import type { NowPlayingSnapshot, Track } from "../platform/contracts";
import { SqlNowPlayingStore } from "../platform/adapters/nowPlaying";
import type { AppServices } from "./app";
import { STUDIO_DEFAULTS_GROUP } from "../platform/settings/studioDefaultsGroup";
import type { PlayHistory } from "./history";
import type { HistoryRuntime } from "./routes/history";
import type { LibraryRuntime } from "./routes/library";
import type { StudioSyncOutcome } from "./routes/studio";
import type { DeskAir, DeskChange } from "./routes/studioNotes";

export interface DeskAirDeps {
  readonly library: Pick<LibraryRuntime, "track" | "hidden" | "coverUrls">;
  readonly history: Pick<PlayHistory, "heard" | "dropUnheard">;
  readonly sync: (channelId: string) => Promise<StudioSyncOutcome | undefined>;
  readonly name: (userId: string) => Promise<string>;
  /** The stored now-playing row: what a show without the desk has on air. */
  readonly row: (channelId: string) => Promise<{ readonly snapshot: NowPlayingSnapshot; readonly updatedAtUtcMs: number } | null>;
  /** How long a silent desk keeps listeners before Auto-DJ returns; `null`: for good. */
  readonly holdMs: () => Promise<number | null>;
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

/** Until when, at `atUtcMs`, listeners have had the desk and not Auto-DJ: while it sounds and for the dead-air time after. */
async function coveredUntil(deps: DeskAirDeps, snapshot: StudioSnapshot, atUtcMs: number, tracks: ReadonlyMap<string, Track>): Promise<number> {
  if (heard(snapshot, atUtcMs, tracks) !== null) return atUtcMs;
  // Silenced by a command, or a deck ran out on its own. Not knowing when, nothing counts as covered.
  const quietAt = snapshot.deskQuietAtUtcMs ?? heard(snapshot, snapshot.asOfUtcMs, tracks)?.endsAtUtcMs;
  if (quietAt === undefined) return snapshot.deskSinceUtcMs ?? atUtcMs;
  const holdMs = await deps.holdMs();
  return holdMs === null ? atUtcMs : Math.min(atUtcMs, quietAt + holdMs);
}

/** Takes the Auto-DJ songs that played wholly under the desk out of the history. */
async function drop(deps: DeskAirDeps, channelId: string, snapshot: StudioSnapshot, atUtcMs: number, tracks: ReadonlyMap<string, Track>): Promise<void> {
  if (snapshot.deskSinceUtcMs === undefined) return;
  await deps.history.dropUnheard(channelId, snapshot.deskSinceUtcMs, await coveredUntil(deps, snapshot, atUtcMs, tracks));
}

async function changed(deps: DeskAirDeps, { channelId, userId, before, after }: DeskChange): Promise<void> {
  // When listeners hear the change: the desk runs ahead of them.
  const atUtcMs = after.asOfUtcMs;
  const tracks = await onDecks(deps, before, after);
  await drop(deps, channelId, before, atUtcMs, tracks);
  const next = heard(after, atUtcMs, tracks);
  const track = next === null ? undefined : tracks.get(next.trackId);
  if (next === null || track === undefined || heard(before, atUtcMs, tracks)?.trackId === next.trackId) return;
  await deps.history.heard(channelId, { startedAtUtcMs: atUtcMs, trackId: track.id, title: track.title, artist: track.artist, durationMs: track.durationMs, isJingle: await isHidden(deps, track), djName: (await deps.name(userId)) || "DJ" });
}

async function liveShow(deps: DeskAirDeps, channelId: string): Promise<StudioSnapshot | null> {
  const show = await deps.sync(channelId);
  return show?.status === "ok" && show.live ? show.snapshot : null;
}

const onDesk = (snapshot: StudioSnapshot | null): StudioSnapshot | null => (snapshot?.deskSinceUtcMs === undefined ? null : snapshot);

const liveDesk = async (deps: DeskAirDeps, channelId: string) => onDesk(await liveShow(deps, channelId));

/** A show over the Auto-DJ's music: the row's track, said to be live. */
async function liveRow(deps: DeskAirDeps, channelId: string, show: StudioSnapshot) {
  const stored = await deps.row(channelId);
  const snapshot: NowPlayingSnapshot = { ...(stored?.snapshot ?? { track: null, voiceLive: false }), mode: "live" };
  return { snapshot, updatedAtUtcMs: stored?.updatedAtUtcMs ?? show.asOfUtcMs };
}

/** The history is put right when it is read, too: a long track on the desk brings no command to do it. */
async function settle(deps: DeskAirDeps, channelId: string): Promise<void> {
  const snapshot = await liveDesk(deps, channelId);
  if (snapshot !== null) await drop(deps, channelId, snapshot, deps.now(), await onDecks(deps, snapshot));
}

async function nowPlaying(deps: DeskAirDeps, channelId: string) {
  const show = await liveShow(deps, channelId);
  if (show === null) return null;
  const desk = onDesk(show);
  if (desk === null) return liveRow(deps, channelId, show);
  // A change already sent is shown at once, so the title never flickers while listeners catch up with the desk.
  const at = Math.max(deps.now(), desk.asOfUtcMs);
  const tracks = await onDecks(deps, desk);
  const on = heard(desk, at, tracks);
  const track = on === null ? undefined : tracks.get(on.trackId);
  // Silent for less than the dead-air time: listeners hear neither the desk nor Auto-DJ.
  if (track === undefined && (await coveredUntil(deps, desk, at, tracks)) < at) return liveRow(deps, channelId, show);
  const snapshot: NowPlayingSnapshot = { mode: "live", track: on === null || track === undefined || (await isHidden(deps, track)) ? null : await shown(deps, track, on.startedAtUtcMs), voiceLive: false };
  return { snapshot, updatedAtUtcMs: desk.asOfUtcMs };
}

const isHidden = async (deps: DeskAirDeps, track: Track): Promise<boolean> => (await deps.library.hidden?.(track)) ?? track.isJingle;

async function shown(deps: DeskAirDeps, track: Track, startedAtUtcMs: number) {
  const coverUrl = (await deps.library.coverUrls?.([track.id]).catch(() => undefined))?.get(track.id) ?? null;
  return { title: track.title, artist: track.artist, album: "", durationMs: track.durationMs, startedAtUtcMs, coverUrl };
}

const failed = (error: unknown): null => {
  logError("desk_air_error", error);
  return null;
};

export function makeDeskAir(deps: DeskAirDeps): DeskAir {
  return {
    changed: async (change) => {
      await changed(deps, change).catch(failed);
    },
    settle: async (channelId) => {
      await settle(deps, channelId).catch(failed);
    },
    nowPlaying: (channelId) => nowPlaying(deps, channelId).catch(failed),
  };
}

/** The history, put right about the desk before each read. */
export function settledHistory(history: HistoryRuntime, desk: DeskAir): HistoryRuntime {
  return {
    recent: async (channelId) => {
      await desk.settle(channelId);
      return history.recent(channelId);
    },
    list: async (query) => {
      await desk.settle(query.channelId);
      return history.list(query);
    },
  };
}

/** Wires the desk to the Library, the history and the studio sessions. */
export function createDeskAir(services: AppServices, library: LibraryRuntime, history: PlayHistory, name: DeskAirDeps["name"]): DeskAir {
  const holdMs = async (): Promise<number | null> => {
    const air = (await services.settings?.get("studioDefaults")) ?? STUDIO_DEFAULTS_GROUP.defaults;
    return air.deadAirEnabled ? air.deadAirSeconds * 1_000 : null;
  };
  const row: DeskAirDeps["row"] = (channelId) => new SqlNowPlayingStore(services.usage.database).read(channelId);
  return makeDeskAir({ library, history, name, row, holdMs, sync: async (channelId) => services.studioSessions?.sync(channelId), now: () => Date.now() });
}

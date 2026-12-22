/** The live DJ's side of the Auto-DJ: what plays next, and their changes to it. */
import {
  changeableItems,
  editTimeline,
  onAirItem,
  playableItems,
  upcomingItems,
  type AutoDjItem,
  type AutoDjMix,
  type AutoDjState,
  type AutoDjTrack,
  type QueueEdit,
} from "../core";
import type { QueueCommand } from "../core/studio/snapshot";
import type { AutoDjPlaylist, AutoDjTrackRow, PlayedTrack } from "../platform/contracts";
import type { SettingsOf } from "../platform/settings";
import type { AutoDjDeps } from "./autoDj";
import type { AutoDjRuntime, DjQueue, QueueEntry } from "./routes/timeline";

/** What the timeline builder lends: how rows become tracks, how state is read and how history entries are made. */
export interface QueueTools {
  readonly toTrack: (row: AutoDjTrackRow, playlist: AutoDjPlaylist | undefined, mediaUrl: string) => AutoDjTrack;
  readonly mixOf: (transitions: SettingsOf<"transitions">, loudness: SettingsOf<"loudness">) => AutoDjMix;
  readonly parseState: (json: string | null) => AutoDjState;
  readonly playedOf: (entry: AutoDjItem) => PlayedTrack;
}

type Tick = (channelId: string) => Promise<{ state: AutoDjState; now: number }>;

/** What the play history should list ahead of now: what will be heard, without a paused track that carries on. */
const planned = (state: AutoDjState, nowUtcMs: number): readonly AutoDjItem[] =>
  playableItems(state).filter((entry) => entry.item.startUtcMs > nowUtcMs && entry.item.cueInMs <= (entry.cue.cueInMs ?? 0));

/** Ends a pause whose show is over, so nothing a DJ left behind keeps the station silent. */
export async function endStalePause(
  deps: AutoDjDeps,
  tools: Pick<QueueTools, "mixOf" | "parseState">,
  channelId: string,
  state: AutoDjState,
): Promise<boolean> {
  const { mixOf, parseState } = tools;
  if (state.pausedAtUtcMs === undefined || (await deps.live?.(channelId)) !== false) return false;
  const [transitions, loudness] = await Promise.all([deps.settings("transitions"), deps.settings("loudness")]);
  const now = deps.now();
  const stored = await deps.store.read(channelId);
  // From the row read now, not the caller's: another request may have resumed it since, and that must stand.
  const next = editTimeline(parseState(stored.stateJson), { type: "resume" }, { channelId, nowUtcMs: now, delayMs: 0, mix: mixOf(transitions, loudness) });
  if (next !== null) await deps.store.save(channelId, JSON.stringify(next), stored.revision, now);
  // Whoever saved it, the caller's copy is out of date.
  return true;
}

/** A track position as time after the item starts, at normal speed. */
const sinceStart = (entry: AutoDjItem, positionMs: number | null): number | null =>
  positionMs === null || positionMs <= entry.item.cueInMs ? null : positionMs - entry.item.cueInMs;

function queueEntry(entry: AutoDjItem, changeable: boolean, coverUrl: string | null): QueueEntry {
  const { itemId, startUtcMs, durationMs } = entry.item;
  return {
    itemId,
    title: entry.title,
    artist: entry.artist,
    coverUrl,
    startUtcMs,
    durationMs,
    introEndsInMs: sinceStart(entry, entry.cue.introEndMs),
    outroStartsInMs: sinceStart(entry, entry.cue.outroStartMs),
    changeable,
  };
}

export function djQueue(deps: AutoDjDeps, tick: Tick, tools: QueueTools): Pick<AutoDjRuntime, "change" | "queue" | "forget"> {
  const { toTrack, mixOf, parseState, playedOf } = tools;
  /** The change a command asks for, with the added track looked up. `null`: the track has gone. */
  const editOf = async (command: QueueCommand): Promise<QueueEdit | null> => {
    if (command.type === "autodj.skip") return { type: "skip" };
    if (command.type === "autodj.pause") return { type: "pause" };
    if (command.type === "autodj.resume") return { type: "resume" };
    if (command.type === "autodj.move") return { type: "move", ...command.payload };
    if (command.type === "autodj.remove") return { type: "remove", ...command.payload };
    const row = await deps.store.track(command.payload.trackId);
    await deps.mediaReady?.();
    const url = row === null ? null : deps.mediaUrl(row.targetId, row.objectKey);
    return row === null || url === null ? null : { type: "add", track: toTrack(row, undefined, url), position: command.payload.position };
  };

  /** Changes the timeline as a DJ asked. Another writer getting there first means reading again, a few times. */
  const apply = async (channelId: string, edit: QueueEdit, delayMs: number): Promise<void> => {
    const [{ commandSaveAttempts }, transitions, loudness] = await Promise.all([
      deps.settings("studioProtocol"),
      deps.settings("transitions"),
      deps.settings("loudness"),
    ]);
    const mix = mixOf(transitions, loudness);
    for (let attempt = 0; attempt < commandSaveAttempts; attempt += 1) {
      // Fills the timeline first, so a skip always has something to go to.
      await tick(channelId);
      const now = deps.now();
      const stored = await deps.store.read(channelId);
      const next = editTimeline(parseState(stored.stateJson), edit, { channelId, nowUtcMs: now, delayMs, mix });
      if (next === null) return;
      if (await deps.store.save(channelId, JSON.stringify(next), stored.revision, now)) {
        // The history noted the old plan for what had not started yet.
        await deps.requeued?.(channelId, now, planned(next, now).map(playedOf));
        await tick(channelId);
        return;
      }
    }
    throw new Error("the queue kept changing");
  };

  const change = async (channelId: string, command: QueueCommand, delayMs: number): Promise<void> => {
    const edit = await editOf(command);
    if (edit !== null) await apply(channelId, edit, delayMs);
  };

  /** One item at a time, read again each time: taking one out moves the later ones and renames them. */
  const forget = async (trackIds: readonly string[]): Promise<void> => {
    const gone = new Set(trackIds);
    for (const channelId of await deps.store.channels()) {
      const first = async (): Promise<{ item: AutoDjItem | undefined; length: number }> => {
        const state = parseState((await deps.store.read(channelId)).stateJson);
        return { item: changeableItems(state, state.pausedAtUtcMs ?? deps.now(), 0).find((entry) => gone.has(entry.item.trackId)), length: state.items.length };
      };
      let next = await first();
      // Never more rounds than there were items, whatever another writer does meanwhile.
      for (let rounds = next.length; next.item !== undefined && rounds > 0; rounds -= 1) {
        await apply(channelId, { type: "remove", itemId: next.item.item.itemId }, 0);
        next = await first();
      }
    }
  };

  return {
    change,
    forget,
    async queue(channelId, delayMs): Promise<DjQueue> {
      const { state, now: clock } = await tick(channelId);
      // While paused, the list stands still at the pause.
      const paused = state.pausedAtUtcMs !== undefined;
      const now = Math.min(clock, state.pausedAtUtcMs ?? clock);
      const changeable = new Set(changeableItems(state, now, paused && now < clock ? 0 : delayMs));
      // During a fade the outgoing track is still on the timeline; the DJ's list starts at the one that took over.
      const from = onAirItem(state, now)?.item.startUtcMs ?? now;
      const shown = upcomingItems(state, now).filter((entry) => entry.item.startUtcMs >= from);
      // A missing picture never holds up the queue.
      const covers = await deps.covers?.(shown.map((entry) => entry.item.trackId)).catch(() => undefined);
      const items = shown.map((entry) => queueEntry(entry, changeable.has(entry), covers?.get(entry.item.trackId) ?? null));
      // Asked for, but listeners still hear the music until then.
      const pausing = (state.pausedAtUtcMs ?? 0) > clock;
      return { serverTimeUtcMs: now, paused, ...(pausing ? { pausing } : {}), items };
    },
  };
}

/**
 * A live DJ's changes to the Auto-DJ timeline: skip, add a track, move or remove an upcoming one. Pure.
 *
 * Listeners follow by reading the timeline again, so a change takes effect `delayMs` from now: whatever is on air or
 * starts before then stays as it is, and everything after it is timed again.
 */
import { onAirItem, place, toItem, upcomingItems, type AutoDjItem, type AutoDjMix, type AutoDjState, type AutoDjTrack, type ItemSource, type Placement } from "./advance";
import { mediaAdvanceMs } from "../playback/tempo";
import type { PlayHistoryEntry } from "./trackSelector";

export type QueueEdit =
  | { readonly type: "skip" }
  | { readonly type: "pause" }
  | { readonly type: "resume" }
  /** Playlists or the schedule changed: what the Auto-DJ had lined up is dropped, to be picked again. */
  | { readonly type: "repick" }
  | { readonly type: "add"; readonly track: AutoDjTrack; readonly position: "next" | "end" }
  | ({ readonly type: "move"; readonly itemId: string } & ({ readonly direction: "up" | "down" | "top" } | { readonly ontoItemId: string }))
  | { readonly type: "remove"; readonly itemId: string }
  /** Tracks that no longer exist: they leave the queue, and the one on air is cut. */
  | { readonly type: "drop"; readonly trackIds: readonly string[] };

export interface EditInput {
  readonly channelId: string;
  readonly nowUtcMs: number;
  readonly delayMs: number;
  readonly mix: AutoDjMix;
}

/** Items that can still be changed: those that start no sooner than `delayMs` from now. */
export function changeableItems(state: AutoDjState, nowUtcMs: number, delayMs: number): readonly AutoDjItem[] {
  return upcomingItems(state, nowUtcMs).filter(({ item }) => item.startUtcMs > nowUtcMs && item.startUtcMs >= nowUtcMs + delayMs);
}

/** An upcoming item: a track already on the timeline, or one being added. */
type Entry = { readonly kind: "kept"; readonly item: AutoDjItem } | { readonly kind: "added"; readonly track: AutoDjTrack };

function sourceOf(entry: Entry): ItemSource {
  if (entry.kind === "added") return entry.track;
  const { item, cue, title, artist, album, hidden } = entry.item;
  return { cue, durationMs: cue.durationMs, trackId: item.trackId, mediaUrl: item.mediaUrl, title, artist, album, isJingle: item.isJingle, hidden };
}

function retime(entry: Entry, at: Placement, channelId: string): AutoDjItem {
  const made = toItem(sourceOf(entry), at, channelId);
  const marks = entry.kind === "added" ? { queued: true } : { queued: entry.item.queued, picked: entry.item.picked };
  // The track is part of the id: a player must not take a different track at the same time for the one it has loaded.
  return { ...made, ...(marks.queued === true ? { queued: true } : {}), ...(marks.picked === undefined ? {} : { picked: marks.picked }), item: { ...made.item, itemId: `${channelId}:${at.startUtcMs}:${made.item.trackId}` } };
}

/** Times `tail` again behind `locked`. `cutAtUtcMs` makes the first of them start then, whatever came before it. */
function rebuild(locked: readonly AutoDjItem[], tail: readonly Entry[], input: EditInput, cutAtUtcMs: number | null): readonly AutoDjItem[] {
  const items = [...locked];
  tail.forEach((entry, index) => {
    const cue = entry.kind === "added" ? entry.track.cue : entry.item.cue;
    const placed = place(items.at(-1) ?? null, { cue }, input);
    const at =
      index === 0 && cutAtUtcMs !== null ? { startUtcMs: cutAtUtcMs, cueInMs: cue.cueInMs ?? 0, tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 } : placed;
    items.push(retime(entry, at, input.channelId));
  });
  return items;
}

const historyKey = (trackId: string, atUtcMs: number): string => `${trackId}@${atUtcMs}`;

/** The same state with the new timeline, and the play history (used to keep repeats apart) following it. */
function withItems(state: AutoDjState, items: readonly AutoDjItem[], added: AutoDjTrack | null): AutoDjState {
  const replaced = new Set(state.items.map(({ item }) => historyKey(item.trackId, item.startUtcMs)));
  const kept = state.history.filter((entry) => !replaced.has(historyKey(entry.trackId, entry.playedAtUtcMs)));
  const keys = new Map(state.history.map((entry) => [entry.trackId, entry] as const));
  const entries: PlayHistoryEntry[] = items.map(({ item }) => ({
    trackId: item.trackId,
    artistKey: added?.trackId === item.trackId ? added.artistKey : (keys.get(item.trackId)?.artistKey ?? ""),
    albumKey: added?.trackId === item.trackId ? added.albumKey : (keys.get(item.trackId)?.albumKey ?? ""),
    playedAtUtcMs: item.startUtcMs,
    isJingle: item.isJingle,
  }));
  const songs = (list: readonly AutoDjItem[]): number => list.filter(({ item }) => !item.isJingle).length;
  return {
    ...state,
    items,
    history: [...kept, ...entries].sort((a, b) => a.playedAtUtcMs - b.playedAtUtcMs),
    nonJinglePlayCount: Math.max(0, state.nonJinglePlayCount + songs(items) - songs(state.items)),
  };
}

/** Cuts the track on air: it fades out from `delayMs` from now and the next one starts there. */
function skip(state: AutoDjState, input: EditInput): AutoDjState | null {
  const current = onAirItem(state, input.nowUtcMs);
  if (current === null) return null;
  const cutAt = input.nowUtcMs + input.delayMs;
  const endsAt = cutAt + input.mix.crossfadeMs;
  const later = state.items.filter(({ item }) => item.startUtcMs > current.item.startUtcMs);
  // It is ending by then anyway, or the next one is already about to start.
  if (current.item.startUtcMs + current.item.durationMs <= endsAt || later.some(({ item }) => item.startUtcMs <= cutAt)) return null;
  const cut: AutoDjItem = { ...current, item: { ...current.item, durationMs: endsAt - current.item.startUtcMs } };
  const before = state.items.filter(({ item }) => item.startUtcMs < current.item.startUtcMs);
  const tail = later.map((item): Entry => ({ kind: "kept", item }));
  return withItems(state, rebuild([...before, cut], tail, input, cutAt), null);
}

/** What each playlist remembered before the dropped picks were made, so an ordered one does not lose its place. */
function rewound(memory: AutoDjState["playlists"], dropped: readonly AutoDjItem[]): AutoDjState["playlists"] {
  const next = { ...memory };
  // Latest first, so the earliest dropped pick of a playlist has the last word.
  for (const { picked } of [...dropped].reverse()) {
    if (picked === undefined) continue;
    if (picked.before === null) delete next[picked.playlistId];
    else next[picked.playlistId] = picked.before;
  }
  return next;
}

/** Drops what the Auto-DJ had lined up. What a DJ queued stays, in its order, and the next refill fills in behind it. */
function repick(state: AutoDjState, input: EditInput): AutoDjState | null {
  const tail = changeableItems(state, input.nowUtcMs, input.delayMs);
  const dropped = tail.filter((entry) => entry.queued !== true);
  if (dropped.length === 0) return null;
  const locked = state.items.filter((entry) => !tail.includes(entry));
  const kept = tail.filter((entry) => entry.queued === true).map((item): Entry => ({ kind: "kept", item }));
  return { ...withItems(state, rebuild(locked, kept, input, null), null), playlists: rewound(state.playlists, dropped) };
}

/** Where a move asks the item at `index` to end up. */
function targetOf(tail: readonly AutoDjItem[], index: number, edit: Extract<QueueEdit, { type: "move" }>): number {
  if ("ontoItemId" in edit) return tail.findIndex(({ item }) => item.itemId === edit.ontoItemId);
  if (edit.direction === "top") return 0;
  return edit.direction === "up" ? index - 1 : index + 1;
}

function reorder(tail: readonly AutoDjItem[], edit: Extract<QueueEdit, { type: "move" | "remove" }>): readonly AutoDjItem[] | null {
  const index = tail.findIndex(({ item }) => item.itemId === edit.itemId);
  const moved = tail[index];
  if (moved === undefined) return null;
  const rest = tail.filter((_, at) => at !== index);
  if (edit.type === "remove") return rest;
  const chosen = { ...moved, queued: true };
  const target = targetOf(tail, index, edit);
  if (target < 0 || target >= tail.length || target === index) return null;
  return [...rest.slice(0, target), chosen, ...rest.slice(target)];
}

/** What listeners may play: while the music is paused, only up to the pause. */
export function playableItems(state: AutoDjState): readonly AutoDjItem[] {
  const at = state.pausedAtUtcMs;
  if (at === undefined) return state.items;
  return state.items
    .filter(({ item }) => item.startUtcMs < at)
    .map((entry) => ({ ...entry, item: { ...entry.item, durationMs: Math.min(entry.item.durationMs, at - entry.item.startUtcMs) } }));
}

function pause(state: AutoDjState, input: EditInput): AutoDjState | null {
  if (state.pausedAtUtcMs !== undefined || onAirItem(state, input.nowUtcMs) === null) return null;
  return { ...state, pausedAtUtcMs: input.nowUtcMs + input.delayMs };
}

/** Carries on where the music stopped: the paused track from its position, the rest moved back by the same time. */
function resume(state: AutoDjState, input: EditInput): AutoDjState | null {
  const { pausedAtUtcMs: at, ...running } = state;
  if (at === undefined) return null;
  // Resumed before the pause was heard: nothing has moved.
  if (input.nowUtcMs <= at) return running;
  const shift = input.nowUtcMs + input.delayMs - at;
  const current = onAirItem({ ...state, items: state.items.filter(({ item }) => item.startUtcMs < at) }, at);
  const later = state.items.filter(({ item }) => item.startUtcMs >= at);
  const moved = later.map((entry) => ({ ...entry, item: { ...entry.item, startUtcMs: entry.item.startUtcMs + shift, itemId: `${input.channelId}:${entry.item.startUtcMs + shift}:${entry.item.trackId}` } }));
  const rest = current === null ? [] : [continued(current, at, shift, input.channelId)];
  // The history keeps the paused track where it first played.
  const items = [...rest, ...moved];
  const next = withItems({ ...running, items: later }, moved, null);
  return { ...next, items };
}

function continued(entry: AutoDjItem, pausedAtUtcMs: number, shift: number, channelId: string): AutoDjItem {
  const { item } = entry;
  const shape = { ratio: item.tempoRatio ?? 1, holdMs: item.tempoHoldMs ?? 0, returnMs: item.tempoReturnMs ?? 0 };
  const cueInMs = item.cueInMs + Math.round(mediaAdvanceMs(shape, pausedAtUtcMs - item.startUtcMs));
  return retime({ kind: "kept", item: entry }, { startUtcMs: pausedAtUtcMs + shift, cueInMs, tempoRatio: 1, tempoHoldMs: 0, tempoReturnMs: 0 }, channelId);
}

/** The state after the change, or `null` when there is nothing to change (the track is already playing or gone). */
export function editTimeline(state: AutoDjState, edit: QueueEdit, input: EditInput): AutoDjState | null {
  if (edit.type === "pause") return pause(state, input);
  if (edit.type === "resume") return resume(state, input);
  const at = state.pausedAtUtcMs;
  // While paused, the queue stands still at the pause: changes are made as of that moment.
  const when = at === undefined || at > input.nowUtcMs ? input : { ...input, nowUtcMs: at, delayMs: 0 };
  return change(state, edit, when);
}

/** Takes `gone` off the timeline and lets what came after it start at `atUtcMs`. */
function closeGap(state: AutoDjState, gone: AutoDjItem, atUtcMs: number, input: EditInput): AutoDjState {
  const start = gone.item.startUtcMs;
  const before = state.items.filter(({ item }) => item.startUtcMs < start);
  const later = state.items.filter(({ item }) => item.startUtcMs > start).map((item): Entry => ({ kind: "kept", item }));
  return withItems(state, rebuild(before, later, input, atUtcMs), null);
}

/**
 * `tail` without the gone tracks. Closing the gaps can put one song next to itself, so the second of such a pair leaves
 * too (unless a DJ queued it) and the refill picks something else when there is anything else.
 */
function withoutGone(tail: readonly AutoDjItem[], gone: ReadonlySet<string>, before: AutoDjItem | undefined): readonly AutoDjItem[] {
  const kept: AutoDjItem[] = [];
  for (const entry of tail) {
    const previous = kept.at(-1) ?? before;
    if (gone.has(entry.item.trackId) || (entry.queued !== true && entry.item.trackId === previous?.item.trackId)) continue;
    kept.push(entry);
  }
  return kept;
}

function drop(state: AutoDjState, gone: ReadonlySet<string>, input: EditInput): AutoDjState | null {
  const tail = changeableItems(state, input.nowUtcMs, input.delayMs);
  const locked = state.items.filter((entry) => !tail.includes(entry));
  const kept = tail.some(({ item }) => gone.has(item.trackId)) ? withoutGone(tail, gone, locked.at(-1)) : tail;
  const trimmed = kept.length === tail.length ? null : withItems(state, rebuild(locked, kept.map((item): Entry => ({ kind: "kept", item })), input, null), null);
  const next = trimmed ?? state;
  const current = onAirItem(next, input.nowUtcMs);
  if (current === null || !gone.has(current.item.trackId)) return trimmed;
  // Paused: there is nothing to carry on with, so what follows is timed from the pause. Playing: it is cut like a skip.
  if (next.pausedAtUtcMs !== undefined) return closeGap(next, current, next.pausedAtUtcMs, input);
  return skip(next, input) ?? trimmed;
}

function change(state: AutoDjState, edit: Exclude<QueueEdit, { type: "pause" | "resume" }>, input: EditInput): AutoDjState | null {
  if (edit.type === "skip") return state.pausedAtUtcMs === undefined ? skip(state, input) : null;
  if (edit.type === "drop") return drop(state, new Set(edit.trackIds), input);
  if (edit.type === "repick") return repick(state, input);
  const tail = changeableItems(state, input.nowUtcMs, input.delayMs);
  const locked = state.items.filter((entry) => !tail.includes(entry));
  if (edit.type === "add") {
    const added: Entry = { kind: "added", track: edit.track };
    const kept = tail.map((item): Entry => ({ kind: "kept", item }));
    const next = edit.position === "next" ? [added, ...kept] : [...kept, added];
    return withItems(state, rebuild(locked, next, input, null), edit.track);
  }
  const next = reorder(tail, edit);
  if (next === null) return null;
  return withItems(state, rebuild(locked, next.map((item): Entry => ({ kind: "kept", item })), input, null), null);
}

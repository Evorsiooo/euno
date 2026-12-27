/**
 * The DJ's desk: two decks and a crossfader. What the DJ does is heard here at once and sent to the server, which
 * has listeners' players copy it a little later. The headphone cue is for this browser only.
 */
import { applyStudioCommand, createStudioSnapshot, studioDeckPositionAt, type StudioSnapshot } from "../../../../core/studio/snapshot";
import type { StudioCommand, StudioDeckId } from "../../../../core/studio/protocolTypes";
import type { DeskMix, DeskTrack, DeskTracks } from "../../../entities/desk/deskMix";
import { field } from "../../../entities/session/json";
import type { CommandBody } from "./api";
import { screenTimings } from "../../../entities/station/timings";

export const SEND_EVERY_MS = 500;

/** What the DJ's browser keeps of the desk across a reload of the same show: marks, and what the server does not send back. */
export type DeskKept = { readonly hot: HotCues; readonly tracks: Readonly<Record<string, Pick<DeskTrack, "bpm" | "beatOffsetMs" | "coverUrl">>> };
export type DeskStore = { readonly read: () => DeskKept | null; readonly write: (kept: DeskKept | null) => void };

/** Places a DJ marked to jump back to, by track: kept in this browser for the length of the show. */
export type HotCues = Readonly<Record<string, readonly (number | null)[]>>;
export const HOT_CUES = 4;

export type DeskView = { readonly on: boolean; readonly hot: HotCues; /** The decks are stopped and listeners are getting the last of the show. */ readonly ending: boolean; readonly state: StudioSnapshot; readonly tracks: DeskTracks; readonly positions: Readonly<Record<StudioDeckId, number>> };

export type DeskDeps = {
  /** The station's pace for a moving fader, in ms. */
  readonly sendEveryMs?: () => number;
  /** Sends one command of the live show. */
  readonly send: (command: CommandBody) => Promise<boolean>;
  readonly store?: DeskStore;
  /** Made at the DJ's first press on the desk, which is when a browser lets audio start. */
  readonly mix: () => DeskMix | null;
  /** How far behind the desk listeners run, in ms: the voice is held back to match. */
  readonly delayMs: () => number;
  readonly holdVoice: (ms: number) => void;
  readonly now?: () => number;
};

export type Fader = "gain" | "low" | "mid" | "high";

const DECKS: readonly StudioDeckId[] = ["A", "B"];

/** The decks of a sync answer of a live show that has a track on one, else null. */
export function deskFromAnswer(body: unknown): { readonly snapshot: StudioSnapshot; readonly tracks: DeskTracks } | null {
  const tracks = field(body, "deskTracks");
  if (field(body, "live") !== true || typeof tracks !== "object" || tracks === null) return null;
  const snapshot = field(body, "snapshot") as StudioSnapshot;
  return { snapshot, tracks: tracks as DeskTracks };
}

export function createDesk(deps: DeskDeps) {
  const now = deps.now ?? (() => Date.now());
  const listeners = new Set<() => void>();
  let view: DeskView = { on: false, hot: {}, ending: false, state: createStudioSnapshot(), tracks: {}, positions: { A: 0, B: 0 } };
  let mix: DeskMix | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  /** By fader: the send that is waiting its turn. */
  const waiting = new Map<string, { command: CommandBody; timer: ReturnType<typeof setTimeout> }>();

  const keep = (): void => {
    const extras = Object.entries(view.tracks).map(([id, { bpm, beatOffsetMs, coverUrl }]) => [id, { bpm, beatOffsetMs, coverUrl }] as const);
    deps.store?.write({ hot: view.hot, tracks: Object.fromEntries(extras) });
  };
  const set = (next: Partial<DeskView>): void => {
    view = { ...view, ...next };
    if (next.hot !== undefined || next.tracks !== undefined) keep();
    for (const listener of [...listeners]) listener();
  };

  const positions = (state: StudioSnapshot, tracks: DeskTracks): DeskView["positions"] => {
    const at = (id: StudioDeckId): number => {
      const deck = state.decks[id];
      const track = deck.trackId === null ? undefined : tracks[deck.trackId];
      return Math.min(studioDeckPositionAt(deck, now()), track?.durationMs ?? 0);
    };
    return { A: at("A"), B: at("B") };
  };

  const look = (): void => {
    mix ??= deps.mix();
    mix?.update(view.state, view.tracks, now(), 1, true);
    const next = positions(view.state, view.tracks);
    // A desk standing still is not drawn again.
    if (next.A !== view.positions.A || next.B !== view.positions.B) set({ positions: next });
  };

  const apply = (command: CommandBody): void => {
    const full = { ...command, version: 1, channelId: "", sessionId: "", actorId: "", seq: view.state.seq, sentAtUtcMs: now() } as unknown as StudioCommand;
    set({ state: applyStudioCommand(view.state, full) });
    look();
  };

  const flush = (key: string): void => {
    const next = waiting.get(key);
    if (next === undefined) return;
    clearTimeout(next.timer);
    waiting.delete(key);
    void deps.send(next.command);
  };
  const flushAll = (): void => [...waiting.keys()].forEach(flush);

  /** Heard here at once, and sent after whatever a fader still had waiting, so the server gets them in order. */
  const act = (command: CommandBody): void => {
    apply(command);
    flushAll();
    void deps.send(command);
  };
  /** A fader moves many times a second: the newest value is sent, a few times a second. */
  const slide = (key: string, command: CommandBody): void => {
    apply(command);
    const held = waiting.get(key);
    if (held !== undefined) held.command = command;
    else waiting.set(key, { command, timer: setTimeout(() => flush(key), deps.sendEveryMs?.() ?? SEND_EVERY_MS) });
  };

  const run = (on: boolean): void => {
    if (on) timer ??= setInterval(look, screenTimings().deskLookMs);
    else {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    }
    deps.holdVoice(on ? deps.delayMs() : 0);
  };

  const position = (deck: StudioDeckId): number => Math.round(positions(view.state, view.tracks)[deck]);

  const stopDecks = (): void => {
    for (const id of DECKS) if (view.state.decks[id].playing) act({ type: "deck.pause", payload: { deckId: id, positionMs: position(id) } });
  };

  return {
    view: (): DeskView => view,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Shows the desk. Going back to Simple stops the decks, so listeners go back to Auto-DJ. */
    setOn(on: boolean): void {
      if (on === view.on) return;
      if (!on) stopDecks();
      set({ on });
      run(on);
    },
    /** Stops the decks and waits until listeners have got there. False if the show ended meanwhile. */
    async windDown(): Promise<boolean> {
      if (view.ending) return false;
      set({ ending: true });
      stopDecks();
      await new Promise<void>((resolve) => setTimeout(resolve, deps.delayMs()));
      const still = view.ending;
      if (still) set({ ending: false });
      return still;
    },
    /** Loudness of a deck as the DJ's browser has it, `0` to `1` and over. */
    level: (deck: StudioDeckId): number => (mix === null || !view.state.decks[deck].playing ? 0 : mix.level(deck)),
    /** Hot cue `slot`: marks here when empty, else moves the deck there. A playing deck plays on from there. */
    hotCue(deck: StudioDeckId, slot: number): void {
      const id = view.state.decks[deck].trackId;
      if (id === null) return;
      const marks = view.hot[id] ?? Array<number | null>(HOT_CUES).fill(null);
      const at = marks[slot] ?? null;
      if (at === null) set({ hot: { ...view.hot, [id]: marks.map((mark, index) => (index === slot ? position(deck) : mark)) } });
      else act({ type: "deck.seek", payload: { deckId: deck, positionMs: at } });
    },
    clearHotCue(deck: StudioDeckId, slot: number): void {
      const id = view.state.decks[deck].trackId;
      if (id === null) return;
      set({ hot: { ...view.hot, [id]: (view.hot[id] ?? []).map((mark, index) => (index === slot ? null : mark)) } });
    },
    /** One move to a place, sent at once: a platter let go. */
    jump(deck: StudioDeckId, positionMs: number): void {
      if (view.state.decks[deck].trackId !== null) act({ type: "deck.seek", payload: { deckId: deck, positionMs: Math.max(0, Math.round(positionMs)) } });
    },
    load(deck: StudioDeckId, id: string, track: DeskTrack, cueInMs: number): void {
      set({ tracks: { ...view.tracks, [id]: track } });
      act({ type: "deck.load", payload: { deckId: deck, trackId: id, cueInMs } });
    },
    toggle(deck: StudioDeckId): void {
      const { playing, trackId } = view.state.decks[deck];
      if (trackId === null) return;
      const ran = position(deck) >= (view.tracks[trackId]?.durationMs ?? 0);
      // A track that ran out starts again from its cue point.
      const from = ran ? (view.state.decks[deck].cueMs ?? 0) : position(deck);
      act(playing && !ran ? { type: "deck.pause", payload: { deckId: deck, positionMs: position(deck) } } : { type: "deck.play", payload: { deckId: deck, positionMs: from } });
    },
    seek(deck: StudioDeckId, positionMs: number): void {
      slide(`seek:${deck}`, { type: "deck.seek", payload: { deckId: deck, positionMs: Math.round(positionMs) } });
    },
    /** Stops the deck at its cue point. */
    toCue(deck: StudioDeckId): void {
      act({ type: "deck.pause", payload: { deckId: deck, positionMs: view.state.decks[deck].cueMs ?? 0 } });
    },
    setCue(deck: StudioDeckId): void {
      act({ type: "deck.cue", payload: { deckId: deck, cueMs: position(deck) } });
    },
    fade(deck: StudioDeckId, fader: Fader, db: number): void {
      if (fader === "gain") return slide(`gain:${deck}`, { type: "deck.gain", payload: { deckId: deck, gainDb: db } });
      const eq = { ...view.state.decks[deck].eq, [`${fader}Db`]: db };
      slide(`eq:${deck}`, { type: "deck.eq", payload: { deckId: deck, ...eq } });
    },
    crossfade(to: number): void {
      slide("crossfader", { type: "crossfader.set", payload: { position: Math.min(1, Math.max(-1, to)), curve: view.state.crossfader.curve } });
    },
    /** Headphones only: nothing is sent. */
    cueDeck(deck: StudioDeckId): void {
      apply({ type: "deck.pfl", payload: { deckId: deck, enabled: !view.state.decks[deck].pfl } });
    },
    /** After a reload: the desk as listeners will have it, moved back to the DJ's own time. */
    restore(snapshot: StudioSnapshot, tracks: DeskTracks): void {
      const back = (id: StudioDeckId) => ({ ...snapshot.decks[id], positionAtUtcMs: Math.max(0, snapshot.decks[id].positionAtUtcMs - deps.delayMs()) });
      const kept = deps.store?.read() ?? null;
      const known = Object.fromEntries(Object.entries(tracks).map(([id, track]) => [id, { ...kept?.tracks[id], ...track }]));
      set({ on: true, hot: kept?.hot ?? {}, tracks: known, state: { ...snapshot, decks: { A: back("A"), B: back("B") } } });
      run(true);
    },
    /** The show is over: the decks are emptied. */
    reset(): void {
      for (const held of waiting.values()) clearTimeout(held.timer);
      waiting.clear();
      run(false);
      mix?.stop();
      set({ on: false, hot: {}, ending: false, state: createStudioSnapshot(), tracks: {}, positions: { A: 0, B: 0 } });
      deps.store?.write(null);
    },
  };
}

export type Desk = ReturnType<typeof createDesk>;

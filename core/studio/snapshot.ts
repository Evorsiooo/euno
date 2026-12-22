/**
 * Studio state snapshots: the state of a live show after a given command, so
 * a listener who joins mid-show starts from current state instead of
 * replaying every command since the broadcast began.
 *
 * Pure and deterministic. The reducer applies one validated command to a
 * snapshot; the command log keeps its snapshot current (see `protocol.ts`).
 */
import { computeCrossfaderGains } from "./mixerGraph";
import type {
  StudioBroadcastMode,
  StudioCommand,
  StudioCrossfadeCurve,
  StudioDeckId,
} from "./protocolTypes";

/** State of one deck. A playing deck's position is `positionMs` at `positionAtUtcMs`, moving forward in real time. */
export interface StudioDeckSnapshot {
  readonly trackId: string | null;
  readonly cueMs: number | null;
  readonly playing: boolean;
  readonly positionMs: number;
  /** UTC time at which `positionMs` was true. */
  readonly positionAtUtcMs: number;
  readonly gainDb: number;
  readonly eq: { readonly lowDb: number; readonly midDb: number; readonly highDb: number };
  readonly pfl: boolean;
  /** The loaded track's length, as the server read it. A deck past it is silent. */
  readonly durationMs?: number;
}

/** Full studio state after command `seq`. Serializable. */
export interface StudioSnapshot {
  /** Sequence number of the last command applied (`0`: none yet). */
  readonly seq: number;
  /** UTC time the last command took effect. */
  readonly asOfUtcMs: number;
  readonly live: boolean;
  readonly mode: StudioBroadcastMode | null;
  readonly title: string | null;
  readonly decks: { readonly A: StudioDeckSnapshot; readonly B: StudioDeckSnapshot };
  readonly crossfader: { readonly position: number; readonly curve: StudioCrossfadeCurve };
  /** Muted state per host id. A host not listed is not muted. */
  readonly micMuted: Readonly<Record<string, boolean>>;
  readonly autodj: { readonly ducked: boolean; readonly targetGainLinear: number };
  /** Number of the latest command that changed the queue: listeners read the timeline again when it moves. */
  readonly queueSeq: number;
  /** Since when listeners have heard the desk. Silences shorter than the dead-air time do not restart it. */
  readonly deskSinceUtcMs?: number;
  /** When the desk last went silent; absent while a deck sounds. A track that ran out is not seen here. */
  readonly deskQuietAtUtcMs?: number;
}

/**
 * The UTC time a command takes effect: the time it asks for, or the time it
 * was sent. The server overwrites `sentAtUtcMs` from its own clock, so this is
 * the one value every listener can schedule against.
 */
export function studioCommandEffectiveAtUtcMs(command: StudioCommand): number {
  return command.applyAtUtcMs ?? command.sentAtUtcMs;
}

function emptyDeck(): StudioDeckSnapshot {
  return {
    trackId: null,
    cueMs: null,
    playing: false,
    positionMs: 0,
    positionAtUtcMs: 0,
    gainDb: 0,
    eq: { lowDb: 0, midDb: 0, highDb: 0 },
    pfl: false,
  };
}

/** The state before any command: off air, decks empty and flat, crossfader centred. */
export function createStudioSnapshot(): StudioSnapshot {
  return {
    seq: 0,
    asOfUtcMs: 0,
    live: false,
    mode: null,
    title: null,
    decks: { A: emptyDeck(), B: emptyDeck() },
    crossfader: { position: 0, curve: "equal_power" },
    micMuted: {},
    autodj: { ducked: false, targetGainLinear: 1 },
    queueSeq: 0,
  };
}

/** Where a deck is at `nowUtcMs`: a playing deck moves forward in real time. Never negative. */
export function studioDeckPositionAt(deck: StudioDeckSnapshot, nowUtcMs: number): number {
  if (!deck.playing) {
    return deck.positionMs;
  }
  return deck.positionMs + Math.max(0, nowUtcMs - deck.positionAtUtcMs);
}

function withDeck(snap: StudioSnapshot, id: StudioDeckId, patch: (d: StudioDeckSnapshot) => StudioDeckSnapshot): StudioSnapshot {
  return { ...snap, decks: { ...snap.decks, [id]: patch(snap.decks[id]) } };
}

/** Freezes a playing deck's position at `at` (used before a change that depends on where it is). */
function settled(deck: StudioDeckSnapshot, at: number): StudioDeckSnapshot {
  return { ...deck, positionMs: studioDeckPositionAt(deck, at), positionAtUtcMs: at };
}

type Handler<K extends StudioCommand["type"]> = (
  snap: StudioSnapshot,
  payload: Extract<StudioCommand, { readonly type: K }>["payload"],
  at: number,
) => StudioSnapshot;
type Handlers = { readonly [K in StudioCommand["type"]]: Handler<K> };

const unchanged = (snap: StudioSnapshot): StudioSnapshot => snap;

/** One handler per command type; a missing type fails to compile. */
const HANDLERS: Handlers = {
  "broadcast.start": (snap, p) => ({ ...snap, live: true, mode: p.mode, title: p.title ?? null }),
  "broadcast.end": (snap, _p, at) => ({
    ...snap,
    live: false,
    decks: {
      A: { ...settled(snap.decks.A, at), playing: false },
      B: { ...settled(snap.decks.B, at), playing: false },
    },
  }),
  "deck.load": (snap, p, at) =>
    withDeck(snap, p.deckId, (d) => ({
      ...d,
      trackId: p.trackId,
      playing: false,
      positionMs: p.cueInMs ?? 0,
      positionAtUtcMs: at,
      cueMs: p.cueInMs ?? null,
    })),
  "deck.play": (snap, p, at) =>
    withDeck(snap, p.deckId, (d) => ({
      ...d,
      playing: true,
      positionMs: p.positionMs ?? studioDeckPositionAt(d, at),
      positionAtUtcMs: at,
    })),
  "deck.pause": (snap, p, at) =>
    withDeck(snap, p.deckId, (d) => ({ ...d, playing: false, positionMs: p.positionMs, positionAtUtcMs: at })),
  "deck.seek": (snap, p, at) =>
    withDeck(snap, p.deckId, (d) => ({ ...d, positionMs: p.positionMs, positionAtUtcMs: at })),
  "deck.cue": (snap, p) => withDeck(snap, p.deckId, (d) => ({ ...d, cueMs: p.cueMs })),
  "deck.gain": (snap, p) => withDeck(snap, p.deckId, (d) => ({ ...d, gainDb: p.gainDb })),
  "deck.eq": (snap, p) =>
    withDeck(snap, p.deckId, (d) => ({ ...d, eq: { lowDb: p.lowDb, midDb: p.midDb, highDb: p.highDb } })),
  "deck.pfl": (snap, p) => withDeck(snap, p.deckId, (d) => ({ ...d, pfl: p.enabled })),
  "crossfader.set": (snap, p) => ({ ...snap, crossfader: { position: p.position, curve: p.curve } }),
  "mic.mute": (snap, p) => ({ ...snap, micMuted: { ...snap.micMuted, [p.hostId]: p.muted } }),
  "autodj.duck": (snap, p) => ({ ...snap, autodj: { ducked: p.ducked, targetGainLinear: p.targetGainLinear } }),
  // One-off events: they change no state a late listener needs.
  "soundboard.trigger": unchanged,
  "autodj.queue": unchanged,
  "autodj.skip": unchanged,
  "autodj.move": unchanged,
  "autodj.remove": unchanged,
  "autodj.pause": unchanged,
  "autodj.resume": unchanged,
  "replay.marker": unchanged,
};

function applyToState(snap: StudioSnapshot, cmd: StudioCommand, at: number): StudioSnapshot {
  const handler = HANDLERS[cmd.type] as (s: StudioSnapshot, p: StudioCommand["payload"], at: number) => StudioSnapshot;
  return handler(snap, cmd.payload, at);
}

const QUEUE_TYPES = ["autodj.skip", "autodj.queue", "autodj.move", "autodj.remove", "autodj.pause", "autodj.resume"] as const;

export type QueueCommand = Extract<StudioCommand, { readonly type: (typeof QUEUE_TYPES)[number] }>;

/** A command that changes what Auto-DJ plays, or when. */
export function isQueueCommand(command: StudioCommand): command is QueueCommand {
  return (QUEUE_TYPES as readonly string[]).includes(command.type);
}

/** What the server knows about the desk that a command does not say. */
export interface StudioDeskFacts {
  /** The dead-air time, after which a silent desk hands back to Auto-DJ. */
  readonly holdMs?: number;
  /** The length of the track a `deck.load` names. */
  readonly loadedMs?: number;
}

/**
 * Applies one command to a snapshot. The command takes effect at
 * {@link studioCommandEffectiveAtUtcMs}; the snapshot's `asOfUtcMs` never
 * moves backward, so a late-arriving command with an earlier time does not
 * rewind it.
 */
export function applyStudioCommand(snapshot: StudioSnapshot, command: StudioCommand): StudioSnapshot {
  return applyServerCommand(snapshot, command, {});
}

/** {@link applyStudioCommand}, with what only the server knows about the desk. */
export function applyServerCommand(snapshot: StudioSnapshot, command: StudioCommand, desk: StudioDeskFacts): StudioSnapshot {
  const at = studioCommandEffectiveAtUtcMs(command);
  const next = applyToState(snapshot, command, at);
  const queueSeq = isQueueCommand(command) ? command.seq : next.queueSeq;
  const applied = { ...next, queueSeq, seq: command.seq, asOfUtcMs: Math.max(snapshot.asOfUtcMs, at) };
  return trackDesk(snapshot, command.type === "deck.load" ? withLength(applied, command.payload.deckId, desk.loadedMs) : applied, at, desk.holdMs ?? 0);
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> & Partial<Pick<T, K>> {
  const copy: Partial<T> = { ...value };
  delete copy[key];
  return copy as Omit<T, K> & Partial<Pick<T, K>>;
}

function withLength(snap: StudioSnapshot, id: StudioDeckId, durationMs: number | undefined): StudioSnapshot {
  return withDeck(snap, id, (d) => (durationMs === undefined ? without(d, "durationMs") : { ...d, durationMs }));
}

/** When each deck the crossfader lets through runs out, or ran out: `Infinity` when its length is not known. */
function deckEnds({ decks, crossfader }: StudioSnapshot, fromUtcMs: number): number[] {
  const fader = computeCrossfaderGains(crossfader.position, crossfader.curve);
  return ([[decks.A, fader.deckAGain], [decks.B, fader.deckBGain]] as const).flatMap(([deck, share]) => {
    if (!deck.playing || share < 0.001) return [];
    const endsAt = deck.durationMs === undefined ? Infinity : deck.positionAtUtcMs + deck.durationMs - deck.positionMs;
    // Over before the time asked about: it was not sounding then.
    return endsAt > fromUtcMs ? [endsAt] : [];
  });
}

const deskSounds = (snap: StudioSnapshot, atUtcMs: number): boolean => deckEnds(snap, atUtcMs).length > 0;

/** When a desk that is silent at `at` fell silent: at the last command that silenced it, or when the last track ran out. */
function quietSince(before: StudioSnapshot, at: number): number | undefined {
  const ranOut = deckEnds(before, before.asOfUtcMs);
  return ranOut.length > 0 ? Math.min(at, Math.max(...ranOut)) : before.deskQuietAtUtcMs;
}

/** Keeps `deskSinceUtcMs` and `deskQuietAtUtcMs` true across a command. */
function trackDesk(before: StudioSnapshot, after: StudioSnapshot, at: number, holdMs: number): StudioSnapshot {
  const sounded = deskSounds(before, at);
  const quietAt = sounded ? undefined : quietSince(before, at);
  const rest = without(after, "deskQuietAtUtcMs");
  if (!deskSounds(after, at)) {
    const silentFrom = sounded ? at : quietAt;
    return silentFrom === undefined ? rest : { ...rest, deskQuietAtUtcMs: silentFrom };
  }
  const resumed = sounded || (quietAt !== undefined && at - quietAt <= holdMs);
  return resumed && before.deskSinceUtcMs !== undefined ? rest : { ...rest, deskSinceUtcMs: at };
}

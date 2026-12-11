/**
 * Channel-scoped, versioned, monotonic-sequence Live Studio command protocol.
 *
 * Guarantees bounded replay-log memory (`maxEntries`), strict structural
 * validation (`parseStudioCommand`), and monotonic sequence enforcement.
 */
import { toSafeIntegerMs } from "../clock/serverClock";
import {
  DEFAULT_STUDIO_LOG_MAX_ENTRIES,
  STUDIO_MAX_ID_LENGTH,
  STUDIO_MAX_TEXT_LENGTH,
  STUDIO_PROTOCOL_VERSION,
  type AppendStudioCommandError,
  type AppendStudioCommandResult,
  type AutodjDuckCommand,
  type AutodjQueueCommand,
  type AutodjSkipCommand,
  type BroadcastEndCommand,
  type BroadcastStartCommand,
  type CrossfaderSetCommand,
  type DeckCueCommand,
  type DeckEqCommand,
  type DeckGainCommand,
  type DeckLoadCommand,
  type DeckPauseCommand,
  type DeckPflCommand,
  type DeckPlayCommand,
  type DeckSeekCommand,
  type MicMuteCommand,
  type ParseStudioCommandResult,
  type ReplayMarkerCommand,
  type SoundboardTriggerCommand,
  type StudioBroadcastMode,
  type StudioCommand,
  type StudioCommandEnvelope,
  type StudioCommandLogState,
  type StudioCommandType,
  type StudioCrossfadeCurve,
  type StudioDeckId,
} from "./protocolTypes";

export {
  DEFAULT_STUDIO_LOG_MAX_ENTRIES,
  STUDIO_MAX_ID_LENGTH,
  STUDIO_MAX_TEXT_LENGTH,
  STUDIO_PROTOCOL_VERSION,
  type AppendStudioCommandError,
  type AppendStudioCommandResult,
  type AutodjDuckCommand,
  type AutodjQueueCommand,
  type AutodjSkipCommand,
  type BroadcastEndCommand,
  type BroadcastStartCommand,
  type CrossfaderSetCommand,
  type DeckCueCommand,
  type DeckEqCommand,
  type DeckGainCommand,
  type DeckLoadCommand,
  type DeckPauseCommand,
  type DeckPflCommand,
  type DeckPlayCommand,
  type DeckSeekCommand,
  type MicMuteCommand,
  type ParseStudioCommandResult,
  type ReplayMarkerCommand,
  type SoundboardTriggerCommand,
  type StudioBroadcastMode,
  type StudioCommand,
  type StudioCommandEnvelope,
  type StudioCommandLogState,
  type StudioCommandType,
  type StudioCrossfadeCurve,
  type StudioDeckId,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonEmptyStr(v: unknown, maxLength: number = STUDIO_MAX_ID_LENGTH): string | null {
  if (typeof v !== "string") {
    return null;
  }
  const trimmed = v.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

function asNonNegInt(v: unknown): number | null {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

function asFiniteRange(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
}

function asDeckId(v: unknown): StudioDeckId | null {
  return v === "A" || v === "B" ? v : null;
}

function asEnum<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/** Text size limits for incoming commands. Default to the protocol constants; stations may change them. */
export interface StudioParseLimits {
  /** Longest id string (default {@link STUDIO_MAX_ID_LENGTH}). */
  readonly maxIdLength?: number;
  /** Longest free text (default {@link STUDIO_MAX_TEXT_LENGTH}). */
  readonly maxTextLength?: number;
}

interface ResolvedLimits {
  readonly id: number;
  readonly text: number;
}

type PayloadValidator = (raw: Record<string, unknown>, limits: ResolvedLimits) => StudioCommand["payload"] | null;

const PAYLOAD_VALIDATORS: Record<StudioCommandType, PayloadValidator> = {
  "broadcast.start": (p, limits) => {
    const mode = asEnum<StudioBroadcastMode>(p["mode"], ["voice_over_autodj", "dj_desk"]);
    const title = p["title"] === undefined ? undefined : asNonEmptyStr(p["title"], limits.text);
    return mode !== null && title !== null ? { mode, ...(title !== undefined ? { title } : {}) } : null;
  },
  "broadcast.end": (p) => {
    const reason = asEnum(p["reason"], ["host_ended", "admin_takeover", "lease_expired"]);
    return reason !== null ? { reason } : null;
  },
  "deck.load": (p, limits) => {
    const deckId = asDeckId(p["deckId"]);
    const trackId = asNonEmptyStr(p["trackId"], limits.id);
    const cueInMs = p["cueInMs"] === undefined ? undefined : asNonNegInt(p["cueInMs"]);
    return deckId && trackId && cueInMs !== null
      ? { deckId, trackId, ...(cueInMs !== undefined ? { cueInMs } : {}) }
      : null;
  },
  "deck.play": (p) => {
    const deckId = asDeckId(p["deckId"]);
    const positionMs = p["positionMs"] === undefined ? undefined : asNonNegInt(p["positionMs"]);
    return deckId && positionMs !== null
      ? { deckId, ...(positionMs !== undefined ? { positionMs } : {}) }
      : null;
  },
  "deck.pause": (p) => {
    const deckId = asDeckId(p["deckId"]);
    const positionMs = asNonNegInt(p["positionMs"]);
    return deckId && positionMs !== null ? { deckId, positionMs } : null;
  },
  "deck.seek": (p) => {
    const deckId = asDeckId(p["deckId"]);
    const positionMs = asNonNegInt(p["positionMs"]);
    return deckId && positionMs !== null ? { deckId, positionMs } : null;
  },
  "deck.cue": (p) => {
    const deckId = asDeckId(p["deckId"]);
    const cueMs = asNonNegInt(p["cueMs"]);
    return deckId && cueMs !== null ? { deckId, cueMs } : null;
  },
  "deck.gain": (p) => {
    const deckId = asDeckId(p["deckId"]);
    const gainDb = asFiniteRange(p["gainDb"], -60, 12);
    return deckId && gainDb !== null ? { deckId, gainDb } : null;
  },
  "deck.eq": (p) => {
    const deckId = asDeckId(p["deckId"]);
    const lowDb = asFiniteRange(p["lowDb"], -24, 12);
    const midDb = asFiniteRange(p["midDb"], -24, 12);
    const highDb = asFiniteRange(p["highDb"], -24, 12);
    return deckId && lowDb !== null && midDb !== null && highDb !== null
      ? { deckId, lowDb, midDb, highDb }
      : null;
  },
  "deck.pfl": (p) => {
    const deckId = asDeckId(p["deckId"]);
    return deckId && typeof p["enabled"] === "boolean" ? { deckId, enabled: p["enabled"] } : null;
  },
  "crossfader.set": (p) => {
    const position = asFiniteRange(p["position"], -1, 1);
    const curve = asEnum<StudioCrossfadeCurve>(p["curve"], ["equal_power", "linear", "cut"]);
    return position !== null && curve !== null ? { position, curve } : null;
  },
  "soundboard.trigger": (p, limits) => {
    const padId = asNonEmptyStr(p["padId"], limits.id);
    const clipTrackId = asNonEmptyStr(p["clipTrackId"], limits.id);
    const gainDb = p["gainDb"] === undefined ? undefined : asFiniteRange(p["gainDb"], -60, 12);
    return padId && clipTrackId && gainDb !== null
      ? { padId, clipTrackId, ...(gainDb !== undefined ? { gainDb } : {}) }
      : null;
  },
  "mic.mute": (p, limits) => {
    const hostId = asNonEmptyStr(p["hostId"], limits.id);
    return hostId && typeof p["muted"] === "boolean" ? { hostId, muted: p["muted"] } : null;
  },
  "autodj.duck": (p) => {
    const targetGainLinear = asFiniteRange(p["targetGainLinear"], 0, 1);
    return typeof p["ducked"] === "boolean" && targetGainLinear !== null
      ? { ducked: p["ducked"], targetGainLinear }
      : null;
  },
  "autodj.queue": (p, limits) => {
    const trackId = asNonEmptyStr(p["trackId"], limits.id);
    const position = asEnum(p["position"], ["next", "end"]);
    return trackId && position ? { trackId, position } : null;
  },
  "autodj.skip": (p, limits) => {
    const reason = p["reason"] === undefined ? undefined : asNonEmptyStr(p["reason"], limits.text);
    return reason !== null ? { ...(reason !== undefined ? { reason } : {}) } : null;
  },
  "replay.marker": (p, limits) => {
    const label = asNonEmptyStr(p["label"], limits.text);
    const offsetMs = asNonNegInt(p["offsetMs"]);
    const kind = asEnum(p["kind"], ["chapter", "highlight", "track_change"]);
    return label && offsetMs !== null && kind ? { label, offsetMs, kind } : null;
  },
};

function parseEnvelope(raw: Record<string, unknown>, maxIdLength: number): StudioCommandEnvelope | null {
  const channelId = asNonEmptyStr(raw["channelId"], maxIdLength);
  const sessionId = asNonEmptyStr(raw["sessionId"], maxIdLength);
  const actorId = asNonEmptyStr(raw["actorId"], maxIdLength);
  const rawSeq = raw["seq"];
  const seq = typeof rawSeq === "number" && Number.isSafeInteger(rawSeq) && rawSeq >= 1 ? rawSeq : null;
  const sentAtUtcMs = asNonNegInt(raw["sentAtUtcMs"]);
  if (!channelId || !sessionId || !actorId || seq === null || sentAtUtcMs === null) {
    return null;
  }
  return { version: STUDIO_PROTOCOL_VERSION, channelId, sessionId, seq, sentAtUtcMs, actorId };
}

/**
 * Validates and parses an untrusted payload into a typed `StudioCommand`.
 * Never throws on malformed inputs; returns `{ ok: false, error }`.
 *
 * Trust: `actorId` and `sentAtUtcMs` here are what the client claimed. The
 * server route that receives a command must overwrite both from the
 * authenticated session and its own clock, and must check that the sender
 * holds the studio lease, before the command is appended or broadcast.
 * The route also caps the raw request size before parsing; this parser caps
 * each text field (`STUDIO_MAX_ID_LENGTH`, `STUDIO_MAX_TEXT_LENGTH`).
 */
export function parseStudioCommand(raw: unknown, limits: StudioParseLimits = {}): ParseStudioCommandResult {
  const resolved: ResolvedLimits = {
    id: limits.maxIdLength ?? STUDIO_MAX_ID_LENGTH,
    text: limits.maxTextLength ?? STUDIO_MAX_TEXT_LENGTH,
  };
  if (!isRecord(raw)) {
    return { ok: false, error: "Command must be a plain object" };
  }
  if (raw["version"] !== STUDIO_PROTOCOL_VERSION) {
    return { ok: false, error: "Unsupported or missing studio protocol version" };
  }
  const envelope = parseEnvelope(raw, resolved.id);
  if (envelope === null) {
    return { ok: false, error: "Invalid studio command envelope fields" };
  }
  const type = raw["type"];
  if (typeof type !== "string" || !Object.hasOwn(PAYLOAD_VALIDATORS, type)) {
    return { ok: false, error: "Unknown studio command type" };
  }
  const payloadRaw = raw["payload"];
  if (!isRecord(payloadRaw)) {
    return { ok: false, error: "Command payload must be an object" };
  }
  const validator = PAYLOAD_VALIDATORS[type as StudioCommandType];
  const validatedPayload = validator(payloadRaw, resolved);
  if (validatedPayload === null) {
    return { ok: false, error: `Invalid payload for command ${type}` };
  }
  return {
    ok: true,
    command: { ...envelope, type: type as StudioCommandType, payload: validatedPayload } as StudioCommand,
  };
}

/**
 * Creates an empty channel- and session-scoped command replay log with a
 * bounded entry capacity (`maxEntries >= 1`).
 */
export function createStudioCommandLog(
  channelId: string,
  sessionId: string,
  maxEntries = DEFAULT_STUDIO_LOG_MAX_ENTRIES,
): StudioCommandLogState {
  const cleanChannel = asNonEmptyStr(channelId);
  const cleanSession = asNonEmptyStr(sessionId);
  const bound = toSafeIntegerMs(maxEntries, "maxEntries");
  if (!cleanChannel || !cleanSession || bound < 1) {
    throw new RangeError("channelId/sessionId must be non-empty and maxEntries >= 1");
  }
  return {
    channelId: cleanChannel,
    sessionId: cleanSession,
    lastSeq: 0,
    maxEntries: bound,
    entries: [],
  };
}

/**
 * Appends a validated `StudioCommand` to the log if channel, session, and
 * monotonic sequence invariants hold, evicting oldest entries past `maxEntries`.
 */
export function appendStudioCommand(
  state: StudioCommandLogState,
  command: StudioCommand,
  options: { readonly requireContiguous?: boolean } = {},
): AppendStudioCommandResult {
  if (command.channelId !== state.channelId) {
    return { ok: false, reason: "channel_mismatch" };
  }
  if (command.sessionId !== state.sessionId) {
    return { ok: false, reason: "session_mismatch" };
  }
  if (command.seq <= state.lastSeq) {
    return { ok: false, reason: "non_monotonic_seq" };
  }
  if (options.requireContiguous === true && command.seq !== state.lastSeq + 1) {
    return { ok: false, reason: "non_contiguous_seq" };
  }

  const combined = [...state.entries, command];
  const bounded =
    combined.length > state.maxEntries
      ? combined.slice(combined.length - state.maxEntries)
      : combined;

  return {
    ok: true,
    state: {
      ...state,
      lastSeq: command.seq,
      entries: bounded,
    },
  };
}

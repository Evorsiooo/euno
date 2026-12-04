import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  appendStudioCommand,
  createStudioCommandLog,
  parseStudioCommand,
  STUDIO_MAX_ID_LENGTH,
  STUDIO_MAX_TEXT_LENGTH,
  STUDIO_PROTOCOL_VERSION,
} from "../../core";

function rawCmd(
  type: unknown,
  payload: unknown,
  seq: unknown = 1,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    version: STUDIO_PROTOCOL_VERSION,
    channelId: "ch-studio",
    sessionId: "sess-1",
    seq,
    sentAtUtcMs: 1_700_000_000_000 + (typeof seq === "number" ? seq : 0) * 100,
    actorId: "dj-1",
    type,
    payload,
    ...overrides,
  };
}

describe("core/studio/protocol — envelope & payload validation", () => {
  it("rejects malformed envelopes with exact error messages", () => {
    expect(parseStudioCommand(null)).toEqual({ ok: false, error: "Command must be a plain object" });
    expect(parseStudioCommand([])).toEqual({ ok: false, error: "Command must be a plain object" });
    expect(parseStudioCommand("str")).toEqual({ ok: false, error: "Command must be a plain object" });
    expect(parseStudioCommand({ version: 99 })).toEqual({
      ok: false,
      error: "Unsupported or missing studio protocol version",
    });

    const badEnvelopes: ReadonlyArray<Record<string, unknown>> = [
      rawCmd("deck.play", { deckId: "A" }, 0),
      rawCmd("deck.play", { deckId: "A" }, 1.5),
      rawCmd("deck.play", { deckId: "A" }, "1"),
      rawCmd("deck.play", { deckId: "A" }, 1, { channelId: "   " }),
      rawCmd("deck.play", { deckId: "A" }, 1, { channelId: 123 }),
      rawCmd("deck.play", { deckId: "A" }, 1, { sessionId: "" }),
      rawCmd("deck.play", { deckId: "A" }, 1, { actorId: "" }),
      rawCmd("deck.play", { deckId: "A" }, 1, { sentAtUtcMs: -1 }),
      rawCmd("deck.play", { deckId: "A" }, 1, { sentAtUtcMs: 1.5 }),
      rawCmd("deck.play", { deckId: "A" }, 1, { sentAtUtcMs: "100" }),
    ];
    for (const env of badEnvelopes) {
      expect(parseStudioCommand(env)).toEqual({ ok: false, error: "Invalid studio command envelope fields" });
    }

    expect(parseStudioCommand(rawCmd("unknown.op", {}))).toEqual({
      ok: false,
      error: "Unknown studio command type",
    });
    expect(parseStudioCommand(rawCmd(123, {}))).toEqual({
      ok: false,
      error: "Unknown studio command type",
    });
    expect(parseStudioCommand(rawCmd("deck.play", "bad"))).toEqual({
      ok: false,
      error: "Command payload must be an object",
    });
    expect(parseStudioCommand(rawCmd("deck.play", []))).toEqual({
      ok: false,
      error: "Command payload must be an object",
    });
  });

  it("rejects invalid payloads for every studio command type", () => {
    const invalidPayloads: ReadonlyArray<readonly [string, Record<string, unknown>]> = [
      ["broadcast.start", { mode: "other" }],
      ["broadcast.start", { mode: "dj_desk", title: "   " }],
      ["broadcast.start", { mode: "dj_desk", title: 123 }],
      ["broadcast.end", { reason: "unknown" }],
      ["broadcast.end", { reason: 42 }],
      ["deck.load", { deckId: "C", trackId: "tr-1" }],
      ["deck.load", { deckId: "A", trackId: " " }],
      ["deck.load", { deckId: "A", trackId: "tr-1", cueInMs: -1 }],
      ["deck.load", { deckId: "A", trackId: "tr-1", cueInMs: 1.5 }],
      ["deck.play", { deckId: "C" }],
      ["deck.play", { deckId: "A", positionMs: -1 }],
      ["deck.pause", { deckId: "C", positionMs: 0 }],
      ["deck.pause", { deckId: "A", positionMs: -1 }],
      ["deck.seek", { deckId: "C", positionMs: 0 }],
      ["deck.seek", { deckId: "A", positionMs: -1 }],
      ["deck.cue", { deckId: "C", cueMs: 0 }],
      ["deck.cue", { deckId: "A", cueMs: -1 }],
      ["deck.gain", { deckId: "C", gainDb: 0 }],
      ["deck.gain", { deckId: "A", gainDb: 13 }],
      ["deck.gain", { deckId: "A", gainDb: -61 }],
      ["deck.gain", { deckId: "A", gainDb: Number.NaN }],
      ["deck.gain", { deckId: "A", gainDb: "0" }],
      ["deck.eq", { deckId: "B", lowDb: -25, midDb: 0, highDb: 0 }],
      ["deck.eq", { deckId: "B", lowDb: 0, midDb: 13, highDb: 0 }],
      ["deck.eq", { deckId: "B", lowDb: 0, midDb: 0, highDb: -25 }],
      ["deck.pfl", { deckId: "C", enabled: true }],
      ["deck.pfl", { deckId: "A", enabled: "yes" }],
      ["crossfader.set", { position: 1.1, curve: "linear" }],
      ["crossfader.set", { position: -1.1, curve: "linear" }],
      ["crossfader.set", { position: 0, curve: "exp" }],
      ["crossfader.set", { position: 0, curve: 1 }],
      ["soundboard.trigger", { padId: "", clipTrackId: "s1" }],
      ["soundboard.trigger", { padId: "p1", clipTrackId: "" }],
      ["soundboard.trigger", { padId: "p1", clipTrackId: "s1", gainDb: 13 }],
      ["mic.mute", { hostId: "", muted: true }],
      ["mic.mute", { hostId: "h1", muted: "true" }],
      ["autodj.duck", { ducked: "yes", targetGainLinear: 0.5 }],
      ["autodj.duck", { ducked: true, targetGainLinear: -0.1 }],
      ["autodj.duck", { ducked: true, targetGainLinear: 1.1 }],
      ["autodj.queue", { trackId: "", position: "next" }],
      ["autodj.queue", { trackId: "tr-1", position: "middle" }],
      ["autodj.skip", { reason: "  " }],
      ["replay.marker", { label: "", offsetMs: 0, kind: "chapter" }],
      ["replay.marker", { label: "Intro", offsetMs: -1, kind: "chapter" }],
      ["replay.marker", { label: "Intro", offsetMs: 0, kind: "other" }],
    ];

    for (const [type, payload] of invalidPayloads) {
      expect(parseStudioCommand(rawCmd(type, payload))).toEqual({
        ok: false,
        error: `Invalid payload for command ${type}`,
      });
    }
  });

  it("parses all 17 studio command types with exact payloads and optional variants", () => {
    const cases: ReadonlyArray<readonly [string, Record<string, unknown>, Record<string, unknown>]> = [
      ["broadcast.start", { mode: "voice_over_autodj", title: " Morning Show " }, { mode: "voice_over_autodj", title: "Morning Show" }],
      ["broadcast.start", { mode: "dj_desk" }, { mode: "dj_desk" }],
      ["broadcast.end", { reason: "host_ended" }, { reason: "host_ended" }],
      ["broadcast.end", { reason: "admin_takeover" }, { reason: "admin_takeover" }],
      ["broadcast.end", { reason: "lease_expired" }, { reason: "lease_expired" }],
      ["deck.load", { deckId: "A", trackId: "tr-1", cueInMs: 250 }, { deckId: "A", trackId: "tr-1", cueInMs: 250 }],
      ["deck.load", { deckId: "B", trackId: "tr-2" }, { deckId: "B", trackId: "tr-2" }],
      ["deck.play", { deckId: "A", positionMs: 0 }, { deckId: "A", positionMs: 0 }],
      ["deck.play", { deckId: "B" }, { deckId: "B" }],
      ["deck.pause", { deckId: "A", positionMs: 12_000 }, { deckId: "A", positionMs: 12_000 }],
      ["deck.seek", { deckId: "B", positionMs: 45_000 }, { deckId: "B", positionMs: 45_000 }],
      ["deck.cue", { deckId: "B", cueMs: 1_500 }, { deckId: "B", cueMs: 1_500 }],
      ["deck.gain", { deckId: "A", gainDb: -60 }, { deckId: "A", gainDb: -60 }],
      ["deck.eq", { deckId: "B", lowDb: -24, midDb: 0, highDb: 12 }, { deckId: "B", lowDb: -24, midDb: 0, highDb: 12 }],
      ["deck.pfl", { deckId: "A", enabled: true }, { deckId: "A", enabled: true }],
      ["crossfader.set", { position: -0.5, curve: "equal_power" }, { position: -0.5, curve: "equal_power" }],
      ["crossfader.set", { position: 1, curve: "linear" }, { position: 1, curve: "linear" }],
      ["crossfader.set", { position: -1, curve: "cut" }, { position: -1, curve: "cut" }],
      ["soundboard.trigger", { padId: "airhorn", clipTrackId: "sfx-1", gainDb: -6 }, { padId: "airhorn", clipTrackId: "sfx-1", gainDb: -6 }],
      ["soundboard.trigger", { padId: "bell", clipTrackId: "sfx-2" }, { padId: "bell", clipTrackId: "sfx-2" }],
      ["mic.mute", { hostId: "dj-1", muted: false }, { hostId: "dj-1", muted: false }],
      ["autodj.duck", { ducked: true, targetGainLinear: 0.25 }, { ducked: true, targetGainLinear: 0.25 }],
      ["autodj.queue", { trackId: "tr-9", position: "next" }, { trackId: "tr-9", position: "next" }],
      ["autodj.queue", { trackId: "tr-10", position: "end" }, { trackId: "tr-10", position: "end" }],
      ["autodj.skip", { reason: "tempo" }, { reason: "tempo" }],
      ["autodj.skip", {}, {}],
      ["replay.marker", { label: "Intro", offsetMs: 0, kind: "chapter" }, { label: "Intro", offsetMs: 0, kind: "chapter" }],
      ["replay.marker", { label: "Drop", offsetMs: 60_000, kind: "highlight" }, { label: "Drop", offsetMs: 60_000, kind: "highlight" }],
      ["replay.marker", { label: "Next", offsetMs: 90_000, kind: "track_change" }, { label: "Next", offsetMs: 90_000, kind: "track_change" }],
    ];

    for (const [idx, [type, payload, expectedPayload]] of cases.entries()) {
      const seq = idx + 1;
      const parsed = parseStudioCommand(rawCmd(type, payload, seq));
      expect(parsed).toEqual({
        ok: true,
        command: {
          version: STUDIO_PROTOCOL_VERSION,
          channelId: "ch-studio",
          sessionId: "sess-1",
          seq,
          sentAtUtcMs: 1_700_000_000_000 + seq * 100,
          actorId: "dj-1",
          type,
          payload: expectedPayload,
        },
      });
    }
  });
});

describe("core/studio/protocol — command log", () => {
  it("enforces monotonic/contiguous sequences and bounded replay log eviction", () => {
    expect(() => createStudioCommandLog(" ", "s1")).toThrow(
      "channelId/sessionId must be non-empty and maxEntries >= 1",
    );
    expect(() => createStudioCommandLog("ch-1", "s1", 0)).toThrow(
      "channelId/sessionId must be non-empty and maxEntries >= 1",
    );
    expect(() => createStudioCommandLog("ch-1", "s1", Number.NaN)).toThrow(
      "maxEntries must be a finite",
    );

    const parseOk = (seq: number, overrides: Record<string, unknown> = {}) => {
      const res = parseStudioCommand(rawCmd("deck.pfl", { deckId: "A", enabled: true }, seq, overrides));
      if (!res.ok) {
        throw new Error(res.error);
      }
      return res.command;
    };

    const minLog = createStudioCommandLog("ch-studio", "sess-1", 1);
    expect(minLog.entries).toEqual([]);
    expect(minLog.maxEntries).toBe(1);

    let log = createStudioCommandLog("ch-studio", "sess-1", 2);
    expect(appendStudioCommand(log, parseOk(1, { channelId: "other" }))).toEqual({
      ok: false,
      reason: "channel_mismatch",
    });
    expect(appendStudioCommand(log, parseOk(1, { sessionId: "other" }))).toEqual({
      ok: false,
      reason: "session_mismatch",
    });
    expect(appendStudioCommand(log, parseOk(2), { requireContiguous: true })).toEqual({
      ok: false,
      reason: "non_contiguous_seq",
    });

    const step1 = appendStudioCommand(log, parseOk(1), { requireContiguous: true });
    expect(step1.ok).toBe(true);
    if (step1.ok) {
      log = step1.state;
    }
    const step2 = appendStudioCommand(log, parseOk(2), { requireContiguous: true });
    expect(step2.ok).toBe(true);
    if (step2.ok) {
      log = step2.state;
    }
    expect(log.entries.map((e) => e.seq)).toEqual([1, 2]);
    expect(appendStudioCommand(log, parseOk(4), { requireContiguous: true })).toEqual({
      ok: false,
      reason: "non_contiguous_seq",
    });

    const step4 = appendStudioCommand(log, parseOk(4));
    expect(step4.ok).toBe(true);
    if (step4.ok) {
      log = step4.state;
    }
    expect(log.lastSeq).toBe(4);
    expect(log.entries.map((e) => e.seq)).toEqual([2, 4]);
    expect(appendStudioCommand(log, parseOk(4))).toEqual({ ok: false, reason: "non_monotonic_seq" });
    expect(appendStudioCommand(log, parseOk(3))).toEqual({ ok: false, reason: "non_monotonic_seq" });
  });
});

describe("core/studio/protocol — size limits and properties", () => {
  const longId = "x".repeat(STUDIO_MAX_ID_LENGTH + 1);
  const longText = "y".repeat(STUDIO_MAX_TEXT_LENGTH + 1);

  it("accepts text at the limit and rejects one character over, for ids and free text", () => {
    const ok = (type: string, payload: unknown, env: Record<string, unknown> = {}) =>
      parseStudioCommand(rawCmd(type, payload, 1, env)).ok;
    const atId = "x".repeat(STUDIO_MAX_ID_LENGTH);
    const atText = "y".repeat(STUDIO_MAX_TEXT_LENGTH);

    expect(ok("deck.load", { deckId: "A", trackId: atId })).toBe(true);
    expect(ok("deck.load", { deckId: "A", trackId: longId })).toBe(false);
    expect(ok("deck.play", { deckId: "A" }, { channelId: atId })).toBe(true);
    expect(ok("deck.play", { deckId: "A" }, { channelId: longId })).toBe(false);
    expect(ok("deck.play", { deckId: "A" }, { sessionId: longId })).toBe(false);
    expect(ok("deck.play", { deckId: "A" }, { actorId: longId })).toBe(false);
    expect(ok("broadcast.start", { mode: "dj_desk", title: atText })).toBe(true);
    expect(ok("broadcast.start", { mode: "dj_desk", title: longText })).toBe(false);
    expect(ok("autodj.skip", { reason: longText })).toBe(false);
    expect(ok("replay.marker", { label: longText, offsetMs: 0, kind: "chapter" })).toBe(false);
    expect(ok("soundboard.trigger", { padId: longId, clipTrackId: "c" })).toBe(false);
    expect(ok("mic.mute", { hostId: longId, muted: true })).toBe(false);
  });

  it("never throws on arbitrary input and never returns a command that breaks its own limits", () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const result = parseStudioCommand(raw);
        if (result.ok) {
          expect(result.command.channelId.length).toBeLessThanOrEqual(STUDIO_MAX_ID_LENGTH);
          expect(result.command.seq).toBeGreaterThanOrEqual(1);
        }
      }),
    );
  });

  it("property: a command is accepted exactly when its ids and text fit the limits", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: STUDIO_MAX_ID_LENGTH + 20 }),
        fc.integer({ min: 0, max: STUDIO_MAX_TEXT_LENGTH + 20 }),
        (idLen, textLen) => {
          const id = "x".repeat(idLen);
          const text = "y".repeat(textLen);
          const byId = parseStudioCommand(rawCmd("deck.load", { deckId: "A", trackId: id }));
          expect(byId.ok).toBe(idLen >= 1 && idLen <= STUDIO_MAX_ID_LENGTH);
          const byText = parseStudioCommand(rawCmd("autodj.skip", { reason: text }));
          expect(byText.ok).toBe(textLen >= 1 && textLen <= STUDIO_MAX_TEXT_LENGTH);
        },
      ),
    );
  });

  it("keeps the log bounded, ordered and monotonic for any append order", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 40 }), { maxLength: 60 }),
        fc.integer({ min: 1, max: 8 }),
        (seqs, bound) => {
          let state = createStudioCommandLog("ch-studio", "sess-1", bound);
          for (const seq of seqs) {
            const parsed = parseStudioCommand(rawCmd("deck.play", { deckId: "A" }, seq));
            if (!parsed.ok) throw new Error("fixture must parse");
            const before = state.lastSeq;
            const result = appendStudioCommand(state, parsed.command);
            expect(result.ok).toBe(seq > before);
            if (result.ok) state = result.state;
            expect(state.entries.length).toBeLessThanOrEqual(bound);
            const seen = state.entries.map((e) => e.seq);
            expect([...seen].sort((a, b) => a - b)).toEqual(seen);
            expect(new Set(seen).size).toBe(seen.length);
            expect(state.lastSeq).toBe(Math.max(before, result.ok ? seq : before));
          }
        },
      ),
    );
  });
});

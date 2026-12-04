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

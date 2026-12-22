import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  appendStudioCommand,
  applyStudioCommand,
  createStudioCommandLog,
  createStudioSnapshot,
  parseStudioCommand,
  studioCommandEffectiveAtUtcMs,
  studioDeckPositionAt,
  syncStudioLog,
  type StudioCommand,
  type StudioCommandLogState,
} from "../../core";

let seqCounter = 0;
function cmd(type: string, payload: unknown, over: Record<string, unknown> = {}): StudioCommand {
  const raw = { version: 1, channelId: "c", sessionId: "s", seq: ++seqCounter, sentAtUtcMs: 1_000 * seqCounter, actorId: "dj", type, payload, ...over };
  const parsed = parseStudioCommand(raw, { maxApplyAheadMs: 5_000 });
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  return parsed.command;
}
function reset(): void {
  seqCounter = 0;
}

describe("core/studio/snapshot", () => {
  it("starts off air with flat, empty decks", () => {
    const s = createStudioSnapshot();
    expect(s).toMatchObject({ seq: 0, live: false, mode: null, title: null });
    expect(s.decks.A).toMatchObject({ trackId: null, playing: false, gainDb: 0, pfl: false });
    expect(s.crossfader).toEqual({ position: 0, curve: "equal_power" });
  });

  it("applies every state-changing command", () => {
    reset();
    let s = createStudioSnapshot();
    const run = (c: StudioCommand) => (s = applyStudioCommand(s, c));
    run(cmd("broadcast.start", { mode: "dj_desk", title: "Show" }));
    expect(s).toMatchObject({ live: true, mode: "dj_desk", title: "Show", seq: 1, asOfUtcMs: 1_000 });
    run(cmd("deck.load", { deckId: "A", trackId: "t1", cueInMs: 500 }));
    expect(s.decks.A).toMatchObject({ trackId: "t1", playing: false, positionMs: 500, cueMs: 500 });
    run(cmd("deck.play", { deckId: "A" }));
    expect(s.decks.A).toMatchObject({ playing: true, positionMs: 500, positionAtUtcMs: 3_000 });
    expect(studioDeckPositionAt(s.decks.A, 5_000)).toBe(2_500);
    expect(studioDeckPositionAt(s.decks.A, 1)).toBe(500);
    run(cmd("deck.seek", { deckId: "A", positionMs: 10_000 }));
    expect(studioDeckPositionAt(s.decks.A, 5_000)).toBe(10_000 + (5_000 - 4_000));
    run(cmd("deck.pause", { deckId: "A", positionMs: 12_000 }));
    expect(s.decks.A).toMatchObject({ playing: false, positionMs: 12_000 });
    expect(studioDeckPositionAt(s.decks.A, 99_999)).toBe(12_000);
    run(cmd("deck.play", { deckId: "A", positionMs: 100 }));
    expect(s.decks.A.positionMs).toBe(100);
    run(cmd("deck.cue", { deckId: "B", cueMs: 42 }));
    run(cmd("deck.gain", { deckId: "B", gainDb: -6 }));
    run(cmd("deck.eq", { deckId: "B", lowDb: -3, midDb: 0, highDb: 2 }));
    run(cmd("deck.pfl", { deckId: "B", enabled: true }));
    expect(s.decks.B).toMatchObject({ cueMs: 42, gainDb: -6, eq: { lowDb: -3, midDb: 0, highDb: 2 }, pfl: true });
    run(cmd("crossfader.set", { position: 0.5, curve: "linear" }));
    expect(s.crossfader).toEqual({ position: 0.5, curve: "linear" });
    run(cmd("mic.mute", { hostId: "h1", muted: true }));
    run(cmd("mic.mute", { hostId: "h2", muted: true }));
    run(cmd("mic.mute", { hostId: "h1", muted: false }));
    expect(s.micMuted).toEqual({ h1: false, h2: true });
    run(cmd("autodj.duck", { ducked: true, targetGainLinear: 0.3 }));
    expect(s.autodj).toEqual({ ducked: true, targetGainLinear: 0.3 });
  });

  it("one-off events change nothing but the sequence number", () => {
    reset();
    const before = createStudioSnapshot();
    for (const c of [
      cmd("soundboard.trigger", { padId: "p", clipTrackId: "x" }),
      cmd("autodj.queue", { trackId: "t", position: "next" }),
      cmd("autodj.skip", {}),
      cmd("replay.marker", { label: "l", offsetMs: 1, kind: "chapter" }),
    ]) {
      const after = applyStudioCommand(before, c);
      // Queue commands only mark that the queue moved.
      expect({ ...after, seq: 0, asOfUtcMs: 0, queueSeq: 0 }).toEqual(before);
      expect(after.seq).toBe(c.seq);
    }
  });

  it("ending the broadcast stops the decks where they were", () => {
    reset();
    let s = createStudioSnapshot();
    s = applyStudioCommand(s, cmd("deck.play", { deckId: "A", positionMs: 0 }));
    s = applyStudioCommand(s, cmd("broadcast.end", { reason: "host_ended" }, { sentAtUtcMs: 6_000 }));
    expect(s.live).toBe(false);
    expect(s.decks.A).toMatchObject({ playing: false, positionMs: 6_000 - 1_000 });
  });

  it("a command with an apply time takes effect then, and the snapshot time never moves backward", () => {
    reset();
    const later = cmd("deck.play", { deckId: "A", positionMs: 0 }, { sentAtUtcMs: 1_000, applyAtUtcMs: 3_000 });
    expect(studioCommandEffectiveAtUtcMs(later)).toBe(3_000);
    let s = applyStudioCommand(createStudioSnapshot(), later);
    expect(s.decks.A.positionAtUtcMs).toBe(3_000);
    expect(s.asOfUtcMs).toBe(3_000);
    s = applyStudioCommand(s, cmd("deck.gain", { deckId: "A", gainDb: -1 }, { sentAtUtcMs: 2_000 }));
    expect(s.asOfUtcMs).toBe(3_000);
  });
});

describe("applyAtUtcMs parsing", () => {
  const base = { version: 1, channelId: "c", sessionId: "s", seq: 1, sentAtUtcMs: 1_000, actorId: "a", type: "autodj.skip", payload: {} };
  it("accepts a time between the send time and the allowed look-ahead, and rejects the rest", () => {
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 1_000 }).ok).toBe(true);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 6_000 }).ok).toBe(true);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 6_001 }).ok).toBe(false);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 999 }).ok).toBe(false);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 1.5 }).ok).toBe(false);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: "x" }).ok).toBe(false);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 6_001 }, { maxApplyAheadMs: 10_000 }).ok).toBe(true);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 1_001 }, { maxApplyAheadMs: 0 }).ok).toBe(false);
    expect(parseStudioCommand({ ...base, applyAtUtcMs: 1_000 }, { maxApplyAheadMs: 0 }).ok).toBe(true);
    const ok = parseStudioCommand(base);
    expect(ok.ok && "applyAtUtcMs" in ok.command).toBe(false);
  });
});

describe("studio command log sync", () => {
  function build(n: number, maxEntries: number): StudioCommandLogState {
    reset();
    let log = createStudioCommandLog("c", "s", maxEntries);
    for (let i = 0; i < n; i++) {
      const r = appendStudioCommand(log, cmd("deck.gain", { deckId: "A", gainDb: i % 10 }));
      if (!r.ok) {
        throw new Error(r.reason);
      }
      log = r.state;
    }
    return log;
  }

  it("keeps the snapshot current even after old entries are evicted", () => {
    const log = build(10, 3);
    expect(log.entries.map((e) => e.seq)).toEqual([8, 9, 10]);
    expect(log.snapshot.seq).toBe(10);
    expect(log.snapshot.decks.A.gainDb).toBe(9);
  });

  it("gives deltas to a client that is only a little behind, and a snapshot to anyone else", () => {
    const log = build(10, 3);
    expect(syncStudioLog(log, 10)).toEqual({ kind: "deltas", entries: [] });
    expect(syncStudioLog(log, 9)).toMatchObject({ kind: "deltas", entries: [{ seq: 10 }] });
    expect(syncStudioLog(log, 7)).toMatchObject({ kind: "deltas", entries: [{ seq: 8 }, { seq: 9 }, { seq: 10 }] });
    expect(syncStudioLog(log, 6)).toEqual({ kind: "snapshot", snapshot: log.snapshot });
    expect(syncStudioLog(log, 0)).toEqual({ kind: "snapshot", snapshot: log.snapshot });
    expect(syncStudioLog(log, 11).kind).toBe("snapshot");
    expect(syncStudioLog(log, -1).kind).toBe("snapshot");
    expect(syncStudioLog(log, 1.5).kind).toBe("snapshot");
    expect(syncStudioLog(createStudioCommandLog("c", "s"), 0)).toEqual({ kind: "deltas", entries: [] });
  });

  it("a log with a sequence gap never claims its deltas are complete", () => {
    reset();
    let log = createStudioCommandLog("c", "s", 10);
    for (const seq of [1, 2, 4]) {
      const r = appendStudioCommand(log, cmd("autodj.skip", {}, { seq }));
      if (!r.ok) {
        throw new Error(r.reason);
      }
      log = r.state;
    }
    expect(syncStudioLog(log, 2).kind).toBe("snapshot");
    expect(syncStudioLog(log, 1).kind).toBe("snapshot");
  });

  it("property: snapshot + later deltas equals the full replay, whatever the log size and join point", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 30 }), (n, maxEntries, joinAt) => {
        const full = build(n, 1_000);
        const log = build(n, maxEntries);
        const since = Math.min(joinAt, n);
        // Client state at `since` = replay of the first `since` commands.
        let client = full.entries.slice(0, since).reduce(applyStudioCommand, createStudioSnapshot());
        const sync = syncStudioLog(log, since);
        client = sync.kind === "snapshot" ? sync.snapshot : sync.entries.reduce(applyStudioCommand, client);
        expect(client).toEqual(full.snapshot);
      }),
      { numRuns: 100 },
    );
  });
});

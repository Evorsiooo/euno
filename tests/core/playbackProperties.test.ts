import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createPlaybackState,
  getTierCapabilities,
  mediaMs,
  monoMs,
  parseScheduledTimeline,
  reducePlayback,
  resolvePlaybackConfig,
  utcMs,
  type DeckId,
  type PlaybackEvent,
  type PlaybackState,
} from "../../core";
import { makeItem, Sim, SERVER_OFFSET_MS } from "./support/playbackSim";

type Op =
  | { readonly kind: "simple"; readonly type: "user_play" | "user_pause" | "audio_unlocked" | "audio_interrupted" | "live_start" | "afk_pause" | "afk_resume" }
  | { readonly kind: "timeline"; readonly count: number; readonly length: number; readonly overlap: number }
  | { readonly kind: "clock" }
  | { readonly kind: "deck"; readonly type: "deck_ready" | "deck_progress" | "deck_paused" | "deck_error"; readonly deck: DeckId; readonly stale: boolean; readonly position: number }
  | { readonly kind: "live_end" }
  | { readonly kind: "woke"; readonly random: number }
  | { readonly kind: "wake"; readonly random: number }
  | { readonly kind: "tier"; readonly minimal: boolean };

const opArb: fc.Arbitrary<{ readonly delay: number; readonly op: Op }> = fc.record({
  delay: fc.integer({ min: 0, max: 40_000 }),
  op: fc.oneof(
    fc.record({
      kind: fc.constant("simple" as const),
      type: fc.constantFrom("user_play", "user_pause", "audio_unlocked", "audio_interrupted", "live_start", "afk_pause", "afk_resume"),
    }),
    fc.record({
      kind: fc.constant("timeline" as const),
      count: fc.integer({ min: 0, max: 4 }),
      length: fc.integer({ min: 5_000, max: 120_000 }),
      overlap: fc.integer({ min: 0, max: 5_000 }),
    }),
    fc.constant({ kind: "clock" as const }),
    fc.record({
      kind: fc.constant("deck" as const),
      type: fc.constantFrom("deck_ready", "deck_progress", "deck_paused", "deck_error"),
      deck: fc.constantFrom("A" as const, "B" as const),
      stale: fc.boolean(),
      position: fc.integer({ min: 0, max: 200_000 }),
    }),
    fc.constant({ kind: "live_end" as const }),
    fc.record({ kind: fc.constant("woke" as const), random: fc.double({ min: 0, max: 1, noNaN: true }) }),
    fc.record({ kind: fc.constant("wake" as const), random: fc.double({ min: 0, max: 1, noNaN: true }) }),
    fc.record({ kind: fc.constant("tier" as const), minimal: fc.boolean() }),
  ),
});

function deckEvent(op: Extract<Op, { kind: "deck" }>, at: ReturnType<typeof monoMs>, state: PlaybackState): PlaybackEvent {
  const generation = (state.decks[op.deck].slot?.generation ?? 0) + (op.stale ? -1 : 0);
  switch (op.type) {
    case "deck_ready":
      return { type: op.type, now: at, deck: op.deck, generation, durationMs: 100_000 };
    case "deck_progress":
      return { type: op.type, now: at, deck: op.deck, generation, mediaMs: mediaMs(op.position) };
    case "deck_paused":
      return { type: op.type, now: at, deck: op.deck, generation };
    case "deck_error":
      return { type: op.type, now: at, deck: op.deck, generation, code: "network", randomUnit: 0.3 };
  }
}

function timelineEvent(op: Extract<Op, { kind: "timeline" }>, now: number): PlaybackEvent {
  const raw = Array.from({ length: op.count }, (_, i) => makeItem(`i${i}`, now - 20_000 + i * (op.length - op.overlap), op.length));
  return { type: "timeline_loaded", now: monoMs(now), items: parseScheduledTimeline(raw).items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + now) };
}

function toEvent(op: Op, now: number, state: PlaybackState): PlaybackEvent {
  const at = monoMs(now);
  switch (op.kind) {
    case "simple":
      return { type: op.type, now: at };
    case "timeline":
      return timelineEvent(op, now);
    case "clock":
      return { type: "clock_synced", now: at, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + now) };
    case "deck":
      return deckEvent(op, at, state);
    case "live_end":
      return { type: "live_end", now: at, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + now) };
    case "woke":
      return { type: "woke", now: at, randomUnit: op.random };
    case "wake":
      return { type: "wake", now: at, randomUnit: op.random };
    case "tier":
      return { type: "tier_changed", now: at, tier: getTierCapabilities(op.minimal ? "minimal" : "full") };
  }
}

function assertInvariants(state: PlaybackState, now: number, nextWake: number | null, maxRetries: number): void {
  const { transport, decks } = state;
  if (transport.kind === "playing" || transport.kind === "loading") {
    expect(decks[transport.deck].slot).not.toBeNull();
  }
  if (transport.kind === "fading") {
    expect(decks[transport.from].slot).not.toBeNull();
    expect(decks[transport.to].slot).not.toBeNull();
    expect(transport.from).not.toBe(transport.to);
  }
  const playing = (["A", "B"] as const).filter((deck) => decks[deck].commandedPlaying);
  expect(playing.length <= 1 || transport.kind === "fading").toBe(true);
  if (nextWake !== null) {
    expect(nextWake).toBeGreaterThan(now);
  }
  expect(state.retryStreak).toBeLessThanOrEqual(maxRetries);
  const active = state.intent.wantsPlay && !state.intent.afkPaused && state.audio === "ready" && state.source === "auto-dj";
  if (!active) {
    expect(transport.kind).toBe("idle");
  }
}

describe("playback machine: properties over random event sequences", () => {
  it("keeps its invariants, never spins, and bounds retries", () => {
    const cfg = resolvePlaybackConfig();
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 60 }), (ops) => {
        let state = createPlaybackState({ channelId: "ch-1" });
        let now = 1_000;
        const generations = new Set<number>();
        for (const { delay, op } of ops) {
          now += delay;
          const result = reducePlayback(state, toEvent(op, now, state), cfg);
          for (const command of result.commands) {
            if (command.type === "load_deck") {
              expect(generations.has(command.generation)).toBe(false);
              generations.add(command.generation);
            }
          }
          state = result.state;
          assertInvariants(state, now, result.nextWakeMono, cfg.maxReconnectAttempts + 1);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("ignores events from stale loads: they never change the state", () => {
    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 30 }), fc.constantFrom("A" as const, "B" as const), (ops, deck) => {
        let state = createPlaybackState({ channelId: "ch-1" });
        let now = 1_000;
        for (const { delay, op } of ops) {
          now += delay;
          state = reducePlayback(state, toEvent(op, now, state)).state;
        }
        const stale = (state.decks[deck].slot?.generation ?? 0) - 1;
        for (const event of [
          { type: "deck_ready", now: monoMs(now), deck, generation: stale, durationMs: 1 },
          { type: "deck_error", now: monoMs(now), deck, generation: stale, code: "network", randomUnit: 0.5 },
          { type: "deck_paused", now: monoMs(now), deck, generation: stale },
        ] as const satisfies readonly PlaybackEvent[]) {
          const before = state;
          const after = reducePlayback(before, event).state;
          expect(after.decks).toEqual(before.decks);
          expect(after.transport).toEqual(before.transport);
          expect(after.intent).toEqual(before.intent);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("playback machine: gapless at any timer cadence", () => {
  it("has no silence across several overlapping tracks whatever the wake throttling and load time", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 60_000 }),
        fc.integer({ min: 50, max: 20_000 }),
        fc.integer({ min: 0, max: 5_000 }),
        (throttleMs, loadDelayMs, overlapMs) => {
          const sim = new Sim({ throttleMs, loadDelayMs, config: { loadTimeoutMs: 40_000 } });
          const length = 70_000;
          sim.timeline = [0, 1, 2, 3].map((i) => makeItem(`t${i}`, i * (length - overlapMs), length));
          sim.start();
          sim.run(3 * (length - overlapMs) + 40_000);
          expect(sim.silentMs(loadDelayMs + 2_000, 3 * (length - overlapMs) + 30_000)).toBe(0);
          const handoffs = sim.commands.filter((c) => c.type === "schedule_transition");
          expect(handoffs.length).toBeGreaterThanOrEqual(3);
        },
      ),
      { numRuns: 60 },
    );
  });
});

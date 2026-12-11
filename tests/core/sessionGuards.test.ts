import { describe, expect, it } from "vitest";
import {
  createAfkGuardState,
  createTabOwnershipState,
  mayPlay,
  reduceAfkGuard,
  reduceTabOwnership,
  type AfkListenerIntent,
} from "../../core";

const CFG = { enabled: true, idlePromptAfterMs: 10_000, autoPauseAfterPromptMs: 5_000 };
const LISTENING: AfkListenerIntent = { wantsPlay: true, afkPaused: false };
const STOPPED: AfkListenerIntent = { wantsPlay: false, afkPaused: false };
const AFK_PAUSED: AfkListenerIntent = { wantsPlay: true, afkPaused: true };

describe("core/playback/afkGuard", () => {
  it("validates configuration and timestamps on creation and reduction", () => {
    for (const bad of [
      { idlePromptAfterMs: Number.NaN, autoPauseAfterPromptMs: 100 },
      { idlePromptAfterMs: 100, autoPauseAfterPromptMs: Number.NaN },
    ]) {
      expect(() => createAfkGuardState({ enabled: true, ...bad })).toThrow("must be a finite");
    }
    for (const bad of [
      { idlePromptAfterMs: 0, autoPauseAfterPromptMs: 100 },
      { idlePromptAfterMs: 100, autoPauseAfterPromptMs: 0 },
    ]) {
      expect(() => createAfkGuardState({ enabled: true, ...bad })).toThrow(
        "idlePromptAfterMs and autoPauseAfterPromptMs must be > 0",
      );
    }
    expect(() => createAfkGuardState(CFG, Number.NaN)).toThrow("nowMonoMs must be a finite");
    const init = createAfkGuardState(CFG, 500);
    expect(init.lastActivityMonoMs).toBe(500);
    expect(init.promptEmittedAtMonoMs).toBeNull();
    // The guard keeps no play or pause flag: the machine's intent is the only owner.
    expect(Object.keys(init).sort()).toEqual(["config", "lastActivityMonoMs", "promptEmittedAtMonoMs"]);
    expect(() => reduceAfkGuard(init, { type: "tick", nowMonoMs: Number.NaN, intent: LISTENING })).toThrow(
      "nowMonoMs must be a finite",
    );
  });

  it("does nothing while disabled, not wanting sound, or already paused by the guard", () => {
    const disabled = createAfkGuardState({ ...CFG, enabled: false });
    expect(reduceAfkGuard(disabled, { type: "tick", nowMonoMs: 50_000, intent: LISTENING }).effects).toEqual([]);
    const guard = createAfkGuardState(CFG);
    expect(reduceAfkGuard(guard, { type: "tick", nowMonoMs: 50_000, intent: STOPPED }).effects).toEqual([]);
    expect(reduceAfkGuard(guard, { type: "tick", nowMonoMs: 50_000, intent: AFK_PAUSED }).effects).toEqual([]);
  });

  it("the idle clock runs only while listening and restarts when listening starts", () => {
    let guard = createAfkGuardState(CFG, 0);
    // Not listening for a long time, then play: no instant prompt.
    guard = reduceAfkGuard(guard, { type: "tick", nowMonoMs: 100_000, intent: STOPPED }).state;
    const started = reduceAfkGuard(guard, { type: "tick", nowMonoMs: 100_001, intent: LISTENING });
    expect(started.effects).toEqual([]);
    expect(reduceAfkGuard(started.state, { type: "tick", nowMonoMs: 109_999, intent: LISTENING }).effects).toEqual([]);
    expect(reduceAfkGuard(started.state, { type: "tick", nowMonoMs: 110_000, intent: LISTENING }).effects).toEqual([
      { type: "emit_afk_prompt", idleForMs: 10_000 },
    ]);
  });

  it("prompts, auto-pauses, and resumes on confirm, deciding only from the machine's intent", () => {
    let guard = createAfkGuardState(CFG, 1_000);
    expect(reduceAfkGuard(guard, { type: "tick", nowMonoMs: 10_999, intent: LISTENING }).effects).toEqual([]);

    const quietAct = reduceAfkGuard(guard, { type: "activity", nowMonoMs: 2_000 });
    expect(quietAct.effects).toEqual([]);
    expect(quietAct.state.lastActivityMonoMs).toBe(2_000);

    const prompt = reduceAfkGuard(quietAct.state, { type: "tick", nowMonoMs: 12_000, intent: LISTENING });
    expect(prompt.effects).toEqual([{ type: "emit_afk_prompt", idleForMs: 10_000 }]);
    expect(prompt.state.promptEmittedAtMonoMs).toBe(12_000);
    // No second prompt while one is showing.
    expect(reduceAfkGuard(prompt.state, { type: "tick", nowMonoMs: 16_999, intent: LISTENING }).effects).toEqual([]);

    // Confirming while the prompt shows dismisses it; nothing to resume.
    const confirmedEarly = reduceAfkGuard(prompt.state, { type: "user_confirm", nowMonoMs: 13_000, intent: LISTENING });
    expect(confirmedEarly.effects).toEqual([{ type: "dismiss_afk_prompt" }]);
    expect(reduceAfkGuard(confirmedEarly.state, { type: "user_confirm", nowMonoMs: 13_500, intent: LISTENING }).effects).toEqual([]);

    // Activity dismisses a showing prompt.
    const again = reduceAfkGuard(confirmedEarly.state, { type: "tick", nowMonoMs: 23_500, intent: LISTENING });
    expect(reduceAfkGuard(again.state, { type: "activity", nowMonoMs: 24_000 }).effects).toEqual([{ type: "dismiss_afk_prompt" }]);

    // Playback stops while the prompt shows: dismissed.
    const stopped = reduceAfkGuard(again.state, { type: "tick", nowMonoMs: 24_500, intent: STOPPED });
    expect(stopped.effects).toEqual([{ type: "dismiss_afk_prompt" }]);
    expect(stopped.state.promptEmittedAtMonoMs).toBeNull();

    // Auto-pause, then (machine now reports afkPaused) confirm resumes.
    guard = reduceAfkGuard(stopped.state, { type: "tick", nowMonoMs: 30_000, intent: LISTENING }).state;
    guard = reduceAfkGuard(guard, { type: "tick", nowMonoMs: 40_000, intent: LISTENING }).state;
    const paused = reduceAfkGuard(guard, { type: "tick", nowMonoMs: 45_000, intent: LISTENING });
    expect(paused.effects).toEqual([{ type: "auto_pause_playback", idleForMs: 20_500 }]);
    expect(paused.state.promptEmittedAtMonoMs).toBeNull();
    expect(reduceAfkGuard(paused.state, { type: "tick", nowMonoMs: 90_000, intent: AFK_PAUSED }).effects).toEqual([]);
    const resumed = reduceAfkGuard(paused.state, { type: "user_confirm", nowMonoMs: 46_000, intent: AFK_PAUSED });
    expect(resumed.effects).toEqual([{ type: "resume_after_afk" }]);
    expect(resumed.state.lastActivityMonoMs).toBe(46_000);
  });

  it("update_config keeps a showing prompt while enabled and drops it when disabled", () => {
    let guard = createAfkGuardState(CFG, 0);
    guard = reduceAfkGuard(guard, { type: "tick", nowMonoMs: 10_000, intent: LISTENING }).state;
    const still = reduceAfkGuard(guard, { type: "update_config", config: { ...CFG, idlePromptAfterMs: 12_000 }, nowMonoMs: 10_500 });
    expect(still.effects).toEqual([]);
    expect(still.state.promptEmittedAtMonoMs).toBe(10_000);
    expect(still.state.lastActivityMonoMs).toBe(10_500);
    const off = reduceAfkGuard(still.state, { type: "update_config", config: { ...CFG, enabled: false }, nowMonoMs: 11_000 });
    expect(off.effects).toEqual([{ type: "dismiss_afk_prompt" }]);
    expect(off.state.promptEmittedAtMonoMs).toBeNull();
    expect(reduceAfkGuard(off.state, { type: "update_config", config: { ...CFG, enabled: false }, nowMonoMs: 11_500 }).effects).toEqual([]);
    expect(() => reduceAfkGuard(off.state, { type: "update_config", config: { ...CFG, idlePromptAfterMs: 0 }, nowMonoMs: 12_000 })).toThrow();
  });
});

describe("core/playback/tabOwnership", () => {
  const fresh = (fade = 300) => createTabOwnershipState("tab-a", { handoffFadeMs: fade });

  it("validates the tab id and the fade", () => {
    expect(() => createTabOwnershipState("  ", { handoffFadeMs: 300 })).toThrow("tabId must be non-empty");
    expect(() => createTabOwnershipState("t", { handoffFadeMs: Number.NaN })).toThrow("handoffFadeMs must be a finite");
    expect(() => createTabOwnershipState("t", { handoffFadeMs: -1 })).toThrow("handoffFadeMs must be >= 0");
    expect(createTabOwnershipState("t", { handoffFadeMs: 0 }).config.handoffFadeMs).toBe(0);
    // No timers, leases or heartbeats exist any more.
    expect(Object.keys(fresh().config)).toEqual(["handoffFadeMs"]);
  });

  it("claim asks for the lock; the grant makes this tab leader, announces it and fades in without a fade when nobody played", () => {
    const claiming = reduceTabOwnership(fresh(), { type: "claim" });
    expect(claiming.state.role).toBe("claiming");
    expect(claiming.commands).toEqual([{ type: "request_lock" }]);
    expect(mayPlay(claiming.state)).toBe(false);
    expect(reduceTabOwnership(claiming.state, { type: "claim" }).commands).toEqual([]);
    const granted = reduceTabOwnership(claiming.state, { type: "lock_granted" });
    expect(granted.state).toMatchObject({ role: "leader", ownerTabId: "tab-a" });
    expect(granted.commands).toEqual([
      { type: "broadcast", message: { type: "tab_claim", tabId: "tab-a" } },
      { type: "start_playback_fade_in", fadeMs: 0 },
    ]);
    expect(mayPlay(granted.state)).toBe(true);
    expect(reduceTabOwnership(granted.state, { type: "claim" }).commands).toEqual([]);
  });

  it("fades in over the handoff time when another tab was known to own playback", () => {
    let s = reduceTabOwnership(fresh(250), { type: "peer_claim", peerTabId: "tab-b" }).state;
    expect(s.ownerTabId).toBe("tab-b");
    s = reduceTabOwnership(s, { type: "claim" }).state;
    const granted = reduceTabOwnership(s, { type: "lock_granted" });
    expect(granted.commands).toContainEqual({ type: "start_playback_fade_in", fadeMs: 250 });
  });

  it("a leader that loses the lock fades out, then pauses; a claim message starts the fade early", () => {
    const leader = reduceTabOwnership(reduceTabOwnership(fresh(), { type: "claim" }).state, { type: "lock_granted" }).state;
    const lost = reduceTabOwnership(leader, { type: "lock_lost" });
    expect(lost.state.role).toBe("yielding");
    expect(lost.commands).toEqual([{ type: "fade_out_and_pause", fadeMs: 300, newOwnerTabId: null }]);
    expect(mayPlay(lost.state)).toBe(true);
    const done = reduceTabOwnership(lost.state, { type: "fade_done" });
    expect(done.state.role).toBe("follower");
    expect(done.commands).toEqual([{ type: "pause_playback_immediate" }]);
    expect(reduceTabOwnership(done.state, { type: "fade_done" }).commands).toEqual([]);

    const early = reduceTabOwnership(leader, { type: "peer_claim", peerTabId: "tab-b" });
    expect(early.commands).toEqual([{ type: "fade_out_and_pause", fadeMs: 300, newOwnerTabId: "tab-b" }]);
    // The lock loss that follows changes nothing, and the owner is remembered.
    const after = reduceTabOwnership(early.state, { type: "lock_lost" });
    expect(after).toEqual({ state: early.state, commands: [] });
    expect(early.state.ownerTabId).toBe("tab-b");
  });

  it("a zero fade pauses at once", () => {
    const leader = reduceTabOwnership(reduceTabOwnership(fresh(0), { type: "claim" }).state, { type: "lock_granted" }).state;
    const lost = reduceTabOwnership(leader, { type: "lock_lost" });
    expect(lost.state.role).toBe("follower");
    expect(lost.commands).toEqual([{ type: "pause_playback_immediate" }]);
  });

  it("ignores its own claim message; a follower only notes the owner", () => {
    const s = fresh();
    expect(reduceTabOwnership(s, { type: "peer_claim", peerTabId: "tab-a" })).toEqual({ state: s, commands: [] });
    expect(reduceTabOwnership(s, { type: "peer_claim", peerTabId: "tab-b" })).toEqual({
      state: { ...s, ownerTabId: "tab-b" },
      commands: [],
    });
  });

  it("losing the lock before a sound was made just returns to follower; a grant nobody waits for is given back", () => {
    const claiming = reduceTabOwnership(fresh(), { type: "claim" }).state;
    expect(reduceTabOwnership(claiming, { type: "lock_lost" })).toEqual({ state: { ...claiming, role: "follower" }, commands: [] });
    expect(reduceTabOwnership(fresh(), { type: "lock_lost" }).commands).toEqual([]);
    expect(reduceTabOwnership(fresh(), { type: "lock_granted" }).commands).toEqual([{ type: "release_lock" }]);
  });

  it("release gives the lock back and pauses, from every role", () => {
    const leader = reduceTabOwnership(reduceTabOwnership(fresh(), { type: "claim" }).state, { type: "lock_granted" }).state;
    const out = reduceTabOwnership(leader, { type: "release" });
    expect(out.state).toMatchObject({ role: "follower", ownerTabId: null });
    expect(out.commands).toEqual([{ type: "release_lock" }, { type: "pause_playback_immediate" }]);
    const yielding = reduceTabOwnership(leader, { type: "lock_lost" }).state;
    expect(reduceTabOwnership(yielding, { type: "release" }).commands).toEqual([{ type: "release_lock" }, { type: "pause_playback_immediate" }]);
    const claiming = reduceTabOwnership(fresh(), { type: "claim" }).state;
    expect(reduceTabOwnership(claiming, { type: "release" })).toEqual({
      state: { ...claiming, role: "follower" },
      commands: [{ type: "release_lock" }],
    });
    expect(reduceTabOwnership(fresh(), { type: "release" }).commands).toEqual([]);
  });

  it("where Web Locks is unavailable the tab plays on its own and never goes silent", () => {
    const standalone = reduceTabOwnership(fresh(), { type: "locks_unavailable" });
    expect(standalone.state.role).toBe("standalone");
    expect(mayPlay(standalone.state)).toBe(true);
    expect(reduceTabOwnership(standalone.state, { type: "claim" }).commands).toEqual([{ type: "start_playback_fade_in", fadeMs: 0 }]);
    expect(reduceTabOwnership(standalone.state, { type: "peer_claim", peerTabId: "tab-b" })).toEqual({ state: standalone.state, commands: [] });
    expect(reduceTabOwnership(standalone.state, { type: "release" }).commands).toEqual([{ type: "pause_playback_immediate" }]);
    // A request that fails after the claim still starts the sound.
    const claiming = reduceTabOwnership(fresh(), { type: "claim" }).state;
    expect(reduceTabOwnership(claiming, { type: "locks_unavailable" })).toEqual({
      state: { ...claiming, role: "standalone" },
      commands: [{ type: "start_playback_fade_in", fadeMs: 0 }],
    });
    // A tab already making sound keeps going.
    const leader = reduceTabOwnership(claiming, { type: "lock_granted" }).state;
    expect(reduceTabOwnership(leader, { type: "locks_unavailable" })).toEqual({ state: { ...leader, role: "standalone" }, commands: [] });
  });
});

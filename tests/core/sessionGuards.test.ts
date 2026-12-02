import { describe, expect, it } from "vitest";
import {
  createAfkGuardState,
  createTabOwnershipState,
  reduceAfkGuard,
  reduceTabOwnership,
} from "../../core";

describe("core/playback/afkGuard", () => {
  it("validates configuration and timestamps on creation and reduction", () => {
    expect(() =>
      createAfkGuardState({ enabled: true, idlePromptAfterMs: Number.NaN, autoPauseAfterPromptMs: 100 }),
    ).toThrow("idlePromptAfterMs must be a finite");
    expect(() =>
      createAfkGuardState({ enabled: true, idlePromptAfterMs: 100, autoPauseAfterPromptMs: Number.NaN }),
    ).toThrow("autoPauseAfterPromptMs must be a finite");
    expect(() =>
      createAfkGuardState({ enabled: true, idlePromptAfterMs: 0, autoPauseAfterPromptMs: 100 }),
    ).toThrow("idlePromptAfterMs and autoPauseAfterPromptMs must be > 0");
    expect(() =>
      createAfkGuardState({ enabled: true, idlePromptAfterMs: 100, autoPauseAfterPromptMs: 0 }),
    ).toThrow("idlePromptAfterMs and autoPauseAfterPromptMs must be > 0");
    expect(() =>
      createAfkGuardState({ enabled: true, idlePromptAfterMs: 100, autoPauseAfterPromptMs: 100 }, Number.NaN),
    ).toThrow("nowMonoMs must be a finite");

    const init = createAfkGuardState(
      { enabled: true, idlePromptAfterMs: 10_000, autoPauseAfterPromptMs: 5_000 },
      500,
    );
    expect(init.isPlaying).toBe(false);
    expect(init.autoPaused).toBe(false);
    expect(init.promptActive).toBe(false);
    expect(init.lastActivityMonoMs).toBe(500);
    expect(() => reduceAfkGuard(init, { type: "tick", nowMonoMs: Number.NaN })).toThrow(
      "nowMonoMs must be a finite",
    );
  });

  it("ignores ticks when disabled, stopped, or already auto-paused", () => {
    const disabled = createAfkGuardState({
      enabled: false,
      idlePromptAfterMs: 1_000,
      autoPauseAfterPromptMs: 500,
    });
    const startedDisabled = reduceAfkGuard(disabled, { type: "playback_started", nowMonoMs: 0 });
    expect(startedDisabled.effects).toEqual([]);
    expect(reduceAfkGuard(startedDisabled.state, { type: "tick", nowMonoMs: 50_000 }).effects).toEqual([]);

    const stopped = createAfkGuardState({
      enabled: true,
      idlePromptAfterMs: 1_000,
      autoPauseAfterPromptMs: 500,
    });
    expect(reduceAfkGuard(stopped, { type: "tick", nowMonoMs: 50_000 }).effects).toEqual([]);

    let active = reduceAfkGuard(stopped, { type: "playback_started", nowMonoMs: 0 }).state;
    active = reduceAfkGuard(active, { type: "tick", nowMonoMs: 1_000 }).state;
    expect(reduceAfkGuard(active, { type: "tick", nowMonoMs: 1_499 })).toMatchObject({
      state: { promptActive: true },
      effects: [],
    });
    const paused = reduceAfkGuard(active, { type: "tick", nowMonoMs: 1_500 });
    expect(paused.state.autoPaused).toBe(true);
    expect(paused.state.isPlaying).toBe(false);
    expect(reduceAfkGuard(paused.state, { type: "tick", nowMonoMs: 10_000 }).effects).toEqual([]);
  });

  it("runs AFK prompt, auto-pause, activity reset, playback_stopped, config updates, and user_confirm", () => {
    let afk = createAfkGuardState(
      { enabled: true, idlePromptAfterMs: 10_000, autoPauseAfterPromptMs: 5_000 },
      1_000,
    );
    afk = reduceAfkGuard(afk, { type: "playback_started", nowMonoMs: 1_000 }).state;
    expect(reduceAfkGuard(afk, { type: "tick", nowMonoMs: 10_999 }).effects).toEqual([]);

    // Activity while no prompt is active produces no dismiss effect.
    const quietAct = reduceAfkGuard(afk, { type: "activity", nowMonoMs: 2_000 });
    expect(quietAct.effects).toEqual([]);
    expect(quietAct.state.lastActivityMonoMs).toBe(2_000);

    const prompt = reduceAfkGuard(quietAct.state, { type: "tick", nowMonoMs: 12_000 });
    expect(prompt.state.promptActive).toBe(true);
    expect(prompt.effects).toEqual([{ type: "emit_afk_prompt", idleForMs: 10_000 }]);

    // Confirming while prompt is active (before auto-pause) dismisses prompt without resume_after_afk.
    const confirmedEarly = reduceAfkGuard(prompt.state, { type: "user_confirm", nowMonoMs: 13_000 });
    expect(confirmedEarly.state.promptActive).toBe(false);
    expect(confirmedEarly.state.isPlaying).toBe(true);
    expect(confirmedEarly.effects).toEqual([{ type: "dismiss_afk_prompt" }]);

    // Confirming when idle and not auto-paused emits no effects.
    expect(reduceAfkGuard(confirmedEarly.state, { type: "user_confirm", nowMonoMs: 13_500 }).effects).toEqual([]);

    // Activity dismisses active prompt; playback_stopped also clears and dismisses active prompt.
    const promptedAgain = reduceAfkGuard(confirmedEarly.state, { type: "tick", nowMonoMs: 23_500 });
    const activityDismiss = reduceAfkGuard(promptedAgain.state, { type: "activity", nowMonoMs: 24_000 });
    expect(activityDismiss.effects).toEqual([{ type: "dismiss_afk_prompt" }]);

    const promptedThird = reduceAfkGuard(activityDismiss.state, { type: "tick", nowMonoMs: 34_000 }).state;
    const stoppedWhilePrompted = reduceAfkGuard(promptedThird, { type: "playback_stopped", nowMonoMs: 34_500 });
    expect(stoppedWhilePrompted.state.isPlaying).toBe(false);
    expect(stoppedWhilePrompted.state.promptActive).toBe(false);
    expect(stoppedWhilePrompted.state.promptEmittedAtMonoMs).toBeNull();
    expect(stoppedWhilePrompted.effects).toEqual([{ type: "dismiss_afk_prompt" }]);

    const stoppedQuiet = reduceAfkGuard(stoppedWhilePrompted.state, { type: "playback_stopped", nowMonoMs: 35_000 });
    expect(stoppedQuiet.effects).toEqual([]);

    // Full auto-pause -> user_confirm resume flow.
    let resumed = reduceAfkGuard(stoppedQuiet.state, { type: "playback_started", nowMonoMs: 40_000 }).state;
    resumed = reduceAfkGuard(resumed, { type: "tick", nowMonoMs: 50_000 }).state;
    const autoPaused = reduceAfkGuard(resumed, { type: "tick", nowMonoMs: 55_000 });
    expect(autoPaused.state.autoPaused).toBe(true);
    expect(autoPaused.state.isPlaying).toBe(false);
    expect(autoPaused.effects).toEqual([{ type: "auto_pause_playback", idleForMs: 15_000 }]);

    const confirmedResume = reduceAfkGuard(autoPaused.state, { type: "user_confirm", nowMonoMs: 56_000 });
    expect(confirmedResume.state.isPlaying).toBe(true);
    expect(confirmedResume.state.autoPaused).toBe(false);
    expect(confirmedResume.effects).toEqual([{ type: "resume_after_afk" }]);

    // update_config keeps prompt when enabled: true, and dismisses only when promptActive && !enabled.
    const prompt4 = reduceAfkGuard(confirmedResume.state, { type: "tick", nowMonoMs: 66_000 }).state;
    const stillEnabled = reduceAfkGuard(prompt4, {
      type: "update_config",
      config: { enabled: true, idlePromptAfterMs: 12_000, autoPauseAfterPromptMs: 5_000 },
      nowMonoMs: 66_500,
    });
    expect(stillEnabled.state.promptActive).toBe(true);
    expect(stillEnabled.effects).toEqual([]);

    const disabled = reduceAfkGuard(stillEnabled.state, {
      type: "update_config",
      config: { enabled: false, idlePromptAfterMs: 12_000, autoPauseAfterPromptMs: 5_000 },
      nowMonoMs: 67_000,
    });
    expect(disabled.state.promptActive).toBe(false);
    expect(disabled.state.promptEmittedAtMonoMs).toBeNull();
    expect(disabled.effects).toEqual([{ type: "dismiss_afk_prompt" }]);

    const disabledAgain = reduceAfkGuard(disabled.state, {
      type: "update_config",
      config: { enabled: false, idlePromptAfterMs: 12_000, autoPauseAfterPromptMs: 5_000 },
      nowMonoMs: 67_500,
    });
    expect(disabledAgain.effects).toEqual([]);
  });
});

describe("core/playback/tabOwnership", () => {
  it("validates tabId, config bounds, and numeric event fields", () => {
    expect(() => createTabOwnershipState("  ")).toThrow("tabId must be non-empty");
    expect(() => createTabOwnershipState("t1", { leaseTimeoutMs: Number.NaN })).toThrow(
      "leaseTimeoutMs must be a finite",
    );
    expect(() => createTabOwnershipState("t1", { heartbeatIntervalMs: Number.NaN })).toThrow(
      "heartbeatIntervalMs must be a finite",
    );
    expect(() => createTabOwnershipState("t1", { handoffFadeMs: Number.NaN })).toThrow(
      "handoffFadeMs must be a finite",
    );
    expect(() => createTabOwnershipState("t1", { leaseTimeoutMs: 0 })).toThrow(
      "leaseTimeoutMs and heartbeatIntervalMs must be > 0",
    );
    expect(() => createTabOwnershipState("t1", { heartbeatIntervalMs: 0 })).toThrow(
      "leaseTimeoutMs and heartbeatIntervalMs must be > 0",
    );
    expect(() => createTabOwnershipState("t1", { handoffFadeMs: -1 })).toThrow(
      "leaseTimeoutMs and heartbeatIntervalMs must be > 0",
    );

    const zeroFade = createTabOwnershipState("tab-z", { handoffFadeMs: 0 });
    expect(zeroFade.role).toBe("follower");
    expect(zeroFade.config.handoffFadeMs).toBe(0);
    expect(() => reduceTabOwnership(zeroFade, { type: "tick", nowMonoMs: Number.NaN })).toThrow(
      "nowMonoMs must be a finite",
    );
    expect(() =>
      reduceTabOwnership(zeroFade, {
        type: "peer_claim",
        peerTabId: "tab-x",
        peerClaimSeq: Number.NaN,
        nowMonoMs: 10,
      }),
    ).toThrow("peerClaimSeq must be a finite");
    expect(() =>
      reduceTabOwnership(zeroFade, {
        type: "peer_release",
        peerTabId: "tab-x",
        peerClaimSeq: Number.NaN,
        nowMonoMs: 10,
      }),
    ).toThrow("peerClaimSeq must be a finite");
  });

  it("handles tie-breakers, heartbeats, self-echoes, yielding release, and lease boundaries", () => {
    const tabB = createTabOwnershipState("tab-b", {
      leaseTimeoutMs: 5_000,
      heartbeatIntervalMs: 1_500,
      handoffFadeMs: 300,
    });

    // Follower ignores heartbeat event and release event.
    expect(reduceTabOwnership(tabB, { type: "heartbeat", nowMonoMs: 100 })).toEqual({
      state: tabB,
      commands: [],
    });
    expect(reduceTabOwnership(tabB, { type: "release", nowMonoMs: 100 })).toEqual({
      state: tabB,
      commands: [],
    });
    // Follower with no owner ignores tick.
    expect(reduceTabOwnership(tabB, { type: "tick", nowMonoMs: 10_000 })).toEqual({
      state: tabB,
      commands: [],
    });

    // Claim leadership -> broadcasts tab_claim and fades in with 0ms (no previous owner).
    const claimed = reduceTabOwnership(tabB, { type: "claim", nowMonoMs: 1_000 });
    expect(claimed.state.role).toBe("leader");
    expect(claimed.commands).toEqual([
      { type: "broadcast", message: { type: "tab_claim", tabId: "tab-b", claimSeq: 1, sentAtMonoMs: 1_000 } },
      { type: "start_playback_fade_in", fadeMs: 0 },
    ]);

    // Explicit heartbeat event from leader broadcasts tab_heartbeat; follower/self echoes are ignored.
    const manualHb = reduceTabOwnership(claimed.state, { type: "heartbeat", nowMonoMs: 1_500 });
    expect(manualHb.state.lastHeartbeatMonoMs).toBe(1_500);
    expect(manualHb.commands).toEqual([
      { type: "broadcast", message: { type: "tab_heartbeat", tabId: "tab-b", claimSeq: 1, sentAtMonoMs: 1_500 } },
    ]);
    expect(
      reduceTabOwnership(manualHb.state, {
        type: "peer_claim",
        peerTabId: "tab-b",
        peerClaimSeq: 99,
        nowMonoMs: 1_600,
      }),
    ).toEqual({ state: manualHb.state, commands: [] });
    expect(
      reduceTabOwnership(manualHb.state, {
        type: "peer_release",
        peerTabId: "tab-b",
        peerClaimSeq: 99,
        nowMonoMs: 1_600,
      }),
    ).toEqual({ state: manualHb.state, commands: [] });

    // Tick before heartbeatIntervalMs (1500 + 1499 = 2999) is no-op; at 3000 emits heartbeat.
    expect(reduceTabOwnership(manualHb.state, { type: "tick", nowMonoMs: 2_999 }).commands).toEqual([]);
    const tickHb = reduceTabOwnership(manualHb.state, { type: "tick", nowMonoMs: 3_000 });
    expect(tickHb.commands).toEqual([
      { type: "broadcast", message: { type: "tab_heartbeat", tabId: "tab-b", claimSeq: 1, sentAtMonoMs: 3_000 } },
    ]);

    // Re-claiming while already self-owner uses fadeMs = 0 and bumps claimSeq.
    const selfReclaim = reduceTabOwnership(tickHb.state, { type: "claim", nowMonoMs: 3_100 });
    expect(selfReclaim.state.claimSeq).toBe(2);
    expect(selfReclaim.commands[1]).toEqual({ type: "start_playback_fade_in", fadeMs: 0 });

    // Lower peerClaimSeq (1 < 2) or equal seq with lower tabId ("tab-a" < "tab-b") does NOT yield.
    const lowerSeq = reduceTabOwnership(selfReclaim.state, {
      type: "peer_claim",
      peerTabId: "tab-z",
      peerClaimSeq: 1,
      nowMonoMs: 3_200,
    });
    expect(lowerSeq.state.role).toBe("leader");
    expect(lowerSeq.commands).toEqual([]);
    const lowerId = reduceTabOwnership(lowerSeq.state, {
      type: "peer_claim",
      peerTabId: "tab-a",
      peerClaimSeq: 2,
      nowMonoMs: 3_300,
    });
    expect(lowerId.state.role).toBe("leader");
    expect(lowerId.commands).toEqual([]);

    // Leader receiving peer_release from another tab ignores release but updates highestSeenSeq.
    const peerRelWhileLeader = reduceTabOwnership(lowerId.state, {
      type: "peer_release",
      peerTabId: "tab-z",
      peerClaimSeq: 5,
      nowMonoMs: 3_350,
    });
    expect(peerRelWhileLeader.state.highestSeenSeq).toBe(5);
    expect(peerRelWhileLeader.commands).toEqual([]);

    // Higher peerClaimSeq (6 > 2) causes yield.
    const yielding = reduceTabOwnership(peerRelWhileLeader.state, {
      type: "peer_claim",
      peerTabId: "tab-a",
      peerClaimSeq: 6,
      nowMonoMs: 3_400,
    });
    expect(yielding.state.role).toBe("yielding");
    expect(yielding.state.handoffEndsAtMonoMs).toBe(3_700);
    expect(yielding.commands).toEqual([
      { type: "fade_out_and_pause", fadeMs: 300, reason: "peer_claimed", newOwnerTabId: "tab-a" },
    ]);

    // Tick at 3699 keeps yielding; manual release while yielding completes immediately.
    expect(reduceTabOwnership(yielding.state, { type: "tick", nowMonoMs: 3_699 }).state.role).toBe("yielding");
    const releasedYield = reduceTabOwnership(yielding.state, { type: "release", nowMonoMs: 3_650 });
    expect(releasedYield.state.role).toBe("follower");
    expect(releasedYield.state.handoffEndsAtMonoMs).toBeNull();
    expect(releasedYield.commands).toEqual([{ type: "pause_playback_immediate" }]);

    // Re-yield via tick completion and test peer_heartbeat lease expiry boundary.
    const observed = reduceTabOwnership(releasedYield.state, {
      type: "peer_heartbeat",
      peerTabId: "tab-c",
      peerClaimSeq: 8,
      nowMonoMs: 4_000,
    }).state;
    expect(reduceTabOwnership(observed, { type: "tick", nowMonoMs: 8_999 }).commands).toEqual([]);
    const expired = reduceTabOwnership(observed, { type: "tick", nowMonoMs: 9_000 });
    expect(expired.state.ownerTabId).toBeNull();
    expect(expired.state.ownerLastSeenMonoMs).toBeNull();
    expect(expired.commands).toEqual([{ type: "owner_lease_expired", expiredTabId: "tab-c" }]);

    // Claiming when peer owns tab-c uses highestSeenSeq + 1 = 9 and fadeMs = 300.
    const reclaim = reduceTabOwnership(observed, { type: "claim", nowMonoMs: 5_000 });
    expect(reclaim.state.claimSeq).toBe(9);
    expect(reclaim.commands[1]).toEqual({ type: "start_playback_fade_in", fadeMs: 300 });

    const selfRelease = reduceTabOwnership(reclaim.state, { type: "release", nowMonoMs: 5_500 });
    expect(selfRelease.state.role).toBe("follower");
    expect(selfRelease.commands).toEqual([
      { type: "broadcast", message: { type: "tab_release", tabId: "tab-b", claimSeq: 9, sentAtMonoMs: 5_500 } },
      { type: "pause_playback_immediate" },
    ]);
  });
});

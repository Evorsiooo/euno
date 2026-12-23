import { expect, it } from "vitest";
import { PRELOAD_MS } from "../../app/features/replays/model/timeline";
import { CLOCKS_GROUP } from "../../platform/settings/groups";
import { PLAYER_GROUP } from "../../platform/settings/playerGroup";
import { OFF_AIR_RECHECK_MAX_MS, OFF_AIR_RECHECK_MS } from "../../app/features/player/model/station";
import { PLAYER_FALLBACK } from "../../app/features/player/model/playerSettings";

it("the player's fallback values are the server's starting values", () => {
  const d = PLAYER_GROUP.defaults;
  expect(PLAYER_FALLBACK.afk).toEqual({ enabled: d.idlePromptEnabled, idlePromptAfterMs: d.idlePromptAfterMs, autoPauseAfterPromptMs: d.autoPauseAfterPromptMs });
  expect(PLAYER_FALLBACK.idleCheckIntervalMs).toBe(d.idleCheckIntervalMs);
  expect(PLAYER_FALLBACK.deckPreRollMs).toBe(d.deckPreRollMs);
  expect(PLAYER_FALLBACK.rateRampStepMs).toBe(d.rateRampStepMs);
  expect(OFF_AIR_RECHECK_MS).toBe(d.offAirRecheckMs);
  expect(OFF_AIR_RECHECK_MAX_MS).toBe(d.offAirRecheckMaxMs);
});

it("starts a replay's file preload where the server's setting starts", () => {
  expect(PRELOAD_MS).toBe(PLAYER_GROUP.defaults.replayPreloadMs);
});

it("the player's clock fallbacks are the server's starting values", () => {
  const d = CLOCKS_GROUP.defaults;
  expect(PLAYER_FALLBACK.clockStaleAfterMs).toBe(d.outputStaleAfterMs);
  expect(PLAYER_FALLBACK.clockTrackMaxRttMs).toBe(d.outputMaxRttMs);
  expect(PLAYER_FALLBACK.clockHistorySize).toBe(d.outputHistorySize);
  expect(PLAYER_FALLBACK.outputMaxLatencyMs).toBe(d.outputMaxLatencyMs);
});

it("the exact-start fallbacks are the server's starting values", () => {
  const d = PLAYER_GROUP.defaults;
  expect(PLAYER_FALLBACK.exactStart).toEqual({
    headMs: d.exactStartHeadMs,
    maxKb: d.exactStartMaxKb,
    toleranceMs: d.exactStartToleranceMs,
    swapMs: d.exactStartSwapMs,
    checkMs: d.exactStartCheckMs,
  });
});

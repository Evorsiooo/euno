import { expect, it } from "vitest";
import { PRELOAD_MS } from "../../app/features/replays/model/timeline";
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

import type { ServerModule } from "../../serverTypes";
import { adaptiveAutoDjManifest as manifest } from "../manifest";
import { weighted } from "../weights";
import { busyness } from "./busyness";
import { adaptiveSettings } from "./settings";

const CHANNEL = "default";

export const adaptiveAutoDjServerModule: ServerModule = {
  manifest,
  settings: adaptiveSettings,
  autoDj: async (context, { nowUtcMs, trackIds }) => {
    const { likesPercent, busyHourBoostPercent, busyHourDays, votesBeforeTrusted } = await context.readSettings(adaptiveSettings);
    if (likesPercent === 0) return null;
    const signals = await context.signals();
    const scores = await signals.trackScores?.(trackIds);
    if (scores === undefined || scores.size === 0) return null;
    const busy = busyHourBoostPercent === 0 || signals.audience === undefined ? 0 : await busyness(signals.audience, CHANNEL, nowUtcMs, busyHourDays);
    const weighting = { strength: likesPercent / 100, busyBoost: busyHourBoostPercent / 100, busyness: busy, doubtVotes: votesBeforeTrusted };
    return { wrap: (selector) => weighted(selector, scores, weighting) };
  },
};

export default adaptiveAutoDjServerModule;

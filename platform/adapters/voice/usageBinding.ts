import type {
  UsageEvaluator,
  UsageRecorder,
  VoiceBudgetState,
  VoiceBudgetView,
  VoiceProviderId,
  VoiceTransport,
  VoiceUsageSink,
} from "../../contracts";
import { VOICE_GROUP } from "../../settings";

const DEFAULT_VOICE_SETTINGS = VOICE_GROUP.defaults;

/**
 * Answers the router's "how full is this provider" from the shared limits
 * evaluator, using the metric each transport counts.
 *
 * - Not enforced (limits off, or no limit set for that source): `ok`.
 * - Hard limit reached: `exhausted`.
 * - Soft limit reached while automatic protection is on: `switch`.
 * - Used amount at or above `prepareAtPercent` of the hard limit (admin setting, default 70):
 *   `prepare`, so the next provider can be warmed up before the switch. Needs a hard limit;
 *   with none set there is nothing to measure against, so `prepare` is not returned.
 * - Otherwise `ok`.
 *
 * An unknown provider id is `exhausted`, so the router never picks it.
 */
export function createVoiceBudgetView(
  evaluator: UsageEvaluator,
  transports: readonly Pick<VoiceTransport, "providerId" | "capabilities">[],
  /** Percent of the hard limit at which `prepare` starts (the `voice` setting). Read on every call. */
  prepareAtPercent: () => number | Promise<number> = () => DEFAULT_VOICE_SETTINGS.prepareAtPercent,
): VoiceBudgetView {
  const metricOf = new Map(transports.map((t) => [t.providerId, t.capabilities.usageMetric] as const));
  return {
    async state(providerId: VoiceProviderId): Promise<VoiceBudgetState> {
      const metric = metricOf.get(providerId);
      if (metric === undefined) {
        return "exhausted";
      }
      const decision = await evaluator.check({ metric, provider: providerId });
      if (!decision.enforced) {
        return "ok";
      }
      if (decision.state === "hard") {
        return "exhausted";
      }
      if (decision.state !== "ok") {
        return decision.shedOptional ? "switch" : "ok";
      }
      const percent = await prepareAtPercent();
      return decision.hardLimit !== null && decision.used >= (decision.hardLimit * percent) / 100 ? "prepare" : "ok";
    },
  };
}

/**
 * Sends measured voice usage to the shared recorder under the provider's own id.
 * The recorder counts whole units, so a fractional amount is rounded up (a short
 * report is never lost, and a limit errs toward switching early).
 */
export function createVoiceUsageSink(recorder: UsageRecorder): VoiceUsageSink {
  return {
    record(event) {
      recorder.recordUsage(event.metric, event.providerId, Math.ceil(event.amount));
    },
  };
}

import type {
  UsageEvaluator,
  UsageRecorder,
  VoiceBudgetState,
  VoiceBudgetView,
  VoiceProviderId,
  VoiceTransport,
  VoiceUsageSink,
} from "../../contracts";

/**
 * Answers the router's "how full is this provider" from the shared limits
 * evaluator, using the metric each transport counts.
 *
 * - Not enforced (limits off, or no limit set for that source): `ok`.
 * - Hard limit reached: `exhausted`.
 * - Soft limit reached while automatic protection is on: `switch`.
 * - Otherwise `ok`.
 *
 * `prepare` is never returned. It needs its own admin threshold below the soft
 * limit, which does not exist yet (see the roadmap), so a switch starts at the
 * soft limit with no early backup join.
 * An unknown provider id is `exhausted`, so the router never picks it.
 */
export function createVoiceBudgetView(
  evaluator: UsageEvaluator,
  transports: readonly Pick<VoiceTransport, "providerId" | "capabilities">[],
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
      return decision.shedOptional ? "switch" : "ok";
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

import type {
  UsageEvaluator,
  UsageRecorder,
  VoiceBudgetState,
  VoiceBudgetView,
  VoiceProviderId,
  VoiceTransport,
  VoiceUsageMetric,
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
  const metricsOf = new Map(
    transports.map((t) => [t.providerId, [t.capabilities.usageMetric, ...(t.capabilities.alsoMeasuredIn ?? [])]] as const),
  );
  return {
    async state(providerId: VoiceProviderId): Promise<VoiceBudgetState> {
      const metrics = metricsOf.get(providerId);
      if (metrics === undefined) {
        return "exhausted";
      }
      const states = await Promise.all(metrics.map((metric) => stateOfMetric(evaluator, providerId, metric, prepareAtPercent)));
      return states.reduce((worst, next) => (SEVERITY[next] > SEVERITY[worst] ? next : worst), "ok" as VoiceBudgetState);
    },
  };
}

const SEVERITY: Readonly<Record<VoiceBudgetState, number>> = { ok: 0, prepare: 1, switch: 2, exhausted: 3 };

async function stateOfMetric(
  evaluator: UsageEvaluator,
  providerId: VoiceProviderId,
  metric: VoiceUsageMetric,
  prepareAtPercent: () => number | Promise<number>,
): Promise<VoiceBudgetState> {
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
}

/**
 * Sends measured voice usage to the shared recorder under the provider's own id.
 * The recorder counts whole units, so a fractional amount is rounded up (a short
 * report is never lost, and a limit errs toward switching early).
 *
 * `voice.peak_participants` is a high-water mark, not a sum: the report is "this many people are
 * in voice now", and only the rise over the highest count already seen in the window is added, so
 * the counter reads as the peak. The highest count comes from `evaluator` (stored plus not yet
 * flushed), or from this process's own counts when none is given or it cannot be read. Two
 * instances that both see a new peak in the same moment each add their rise, so the counter can
 * read higher than the true peak. That errs toward switching early, never toward overspending.
 */
export function createVoiceUsageSink(recorder: UsageRecorder, evaluator?: Pick<UsageEvaluator, "check">): VoiceUsageSink {
  return {
    record(event) {
      const amount = Math.ceil(event.amount);
      if (event.metric !== "voice.peak_participants") {
        recorder.recordUsage(event.metric, event.providerId, amount);
        return;
      }
      return recordPeak(recorder, evaluator, event.providerId, amount);
    },
  };
}

async function recordPeak(
  recorder: UsageRecorder,
  evaluator: Pick<UsageEvaluator, "check"> | undefined,
  providerId: string,
  level: number,
): Promise<void> {
  const metric = "voice.peak_participants";
  let seen = recorder.flushedAmount(metric, providerId) + recorder.pendingAmount(metric, providerId);
  if (evaluator !== undefined) {
    try {
      seen = (await evaluator.check({ metric, provider: providerId })).used;
    } catch {
      // The limits store could not be read: the process's own counts are the best answer left.
    }
  }
  if (level > seen) {
    recorder.recordUsage(metric, providerId, level - seen);
  }
}

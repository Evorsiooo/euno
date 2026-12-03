import type { UsageKey, UsageSource } from "../../contracts";

const METRIC_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const PROVIDER_ID = /^[a-z][a-z0-9-]*$/;

function sourceId(key: UsageKey): string {
  return `${key.provider}\u0000${key.metric}`;
}

/**
 * Sources declared by adapters. Adding a provider or metric is a `declare` call;
 * no contract or union type changes. The registry holds no limit values.
 */
export class MetricRegistry {
  private readonly sources = new Map<string, UsageSource>();

  /** Declares one source. Throws on a bad id, an unknown window, or a second declaration. */
  declare(source: UsageSource): void {
    if (!METRIC_ID.test(source.metric)) {
      throw new RangeError("Metric id must be lowercase dotted words, for example db.rows_written");
    }
    if (!PROVIDER_ID.test(source.provider)) {
      throw new RangeError("Provider id must be lowercase words joined by hyphens");
    }
    if (source.window !== "day" && source.window !== "month") {
      throw new RangeError("Usage window must be day or month");
    }
    const id = sourceId(source);
    if (this.sources.has(id)) {
      throw new Error(`Usage source already declared: ${source.provider} ${source.metric}`);
    }
    this.sources.set(id, { ...source });
  }

  get(key: UsageKey): UsageSource | undefined {
    return this.sources.get(sourceId(key));
  }

  /** Like `get`, but throws when nobody declared the source (a programming error). */
  require(key: UsageKey): UsageSource {
    const found = this.get(key);
    if (found === undefined) {
      throw new Error(`Usage source not declared: ${key.provider} ${key.metric}`);
    }
    return found;
  }

  list(): readonly UsageSource[] {
    return [...this.sources.values()];
  }
}

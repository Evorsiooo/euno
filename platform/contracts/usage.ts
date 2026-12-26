/**
 * Usage tracking and admin-configurable limits contract (ADR 0003, decision 5).
 *
 * Metric names are neutral (`db.rows_written`, `http.requests`, `voice.minutes`).
 * A *source* is one metric measured for one provider id (a database, a bucket,
 * a voice provider, a host). The provider decides the billing window, so the
 * window belongs to the source, not to the metric. No limit value lives in
 * this contract or in any adapter: limits are admin settings.
 */

export type UsageWindow = "day" | "month";

/** One metric measured for one provider, declared by the adapter that causes it. */
export interface UsageSource {
  readonly metric: string;
  readonly provider: string;
  readonly unit: string;
  /** `current`: a total read when asked (see `UsageTotals`), never counted up and never reset. */
  readonly window: UsageWindow | "current";
  /** Short label shown in Admin. */
  readonly label: string;
}

export interface UsageKey {
  readonly metric: string;
  readonly provider: string;
}

export interface UsageIncrement extends UsageKey {
  readonly window: UsageWindow;
  readonly amount: number;
}

/** Counter value for one source in the window that contains the read time. */
export interface UsageReading extends UsageKey {
  readonly window: UsageWindow;
  readonly used: number;
}

/**
 * Durable additive counters. Implementations: a coordinator object,
 * a SQL table, or memory (tests and single-process use).
 * Increments are non-negative integers and are summed per UTC window.
 */
export interface UsageStore {
  addUsage(increments: readonly UsageIncrement[], nowUtcMs: number): Promise<void>;
  /** Every counter in the day and month windows that contain `nowUtcMs`. */
  readCurrentUsage(nowUtcMs: number): Promise<readonly UsageReading[]>;
}

/** Where calls are counted. Synchronous and cheap; flushing is batched. */
export interface UsageRecorder {
  /** Throws on a source nobody declared, or on a negative / non-finite amount. */
  recordUsage(metric: string, provider: string, amount: number): void;
  /** Amount counted in this process and not yet flushed. */
  pendingAmount(metric: string, provider: string): number;
  /** Amount this process has written to the store since it started. Only grows. */
  flushedAmount(metric: string, provider: string): number;
  /** Writes pending counts to the store now. Resolves `false` if the store failed (counts are kept). */
  flush(): Promise<boolean>;
}

/** Admin-set limit for one source. `null` means no limit of that kind. */
export interface UsageLimit {
  readonly scope: string;
  readonly provider: string;
  readonly metric: string;
  readonly softLimit: number | null;
  readonly hardLimit: number | null;
  readonly enabled: boolean;
}

/** Master switches and timings, all admin-editable. */
export interface UsageSettings {
  /** Off: nothing is warned about, shed or refused. Counting continues. */
  readonly limitsEnabled: boolean;
  /** Off: soft limits no longer shed optional paths or advise voice switching. Hard limits still refuse. */
  readonly protectionEnabled: boolean;
  /** How long settings and counters are cached in memory. */
  readonly cacheSeconds: number;
  /** Minimum time between counter flushes. */
  readonly flushIntervalSeconds: number;
}

export interface UsageSettingsChange {
  readonly settings?: UsageSettings;
  readonly upsertLimits?: readonly UsageLimit[];
  readonly deleteLimits?: readonly Pick<UsageLimit, "scope" | "provider" | "metric">[];
  /** What was last accepted of each plan named here, by plan id. Plans not named keep their record. */
  readonly planRecords?: PlanRecords;
}

/** The numbers of each plan the admin took or chose to pass over, so a later change can be told apart. */
export type PlanRecords = Readonly<Record<string, PlanRecord>>;

export interface PlanRecord {
  /** The date the taken numbers were checked: a plan checked earlier than this is out of date. */
  readonly checkedOn: string;
  readonly numbers: readonly Pick<UsageLimit, "provider" | "metric" | "softLimit" | "hardLimit">[];
}

/** Admin settings kept in the app's own database. A change is applied atomically. */
export interface UsageSettingsStore {
  loadSettings(): Promise<UsageSettings | null>;
  listLimits(): Promise<readonly UsageLimit[]>;
  loadPlanRecords(): Promise<PlanRecords>;
  saveChange(change: UsageSettingsChange): Promise<void>;
}

export type UsageState = "ok" | "soft" | "hard";

export interface UsageDecision {
  readonly metric: string;
  readonly provider: string;
  readonly state: UsageState;
  /** The action may proceed. False only for a hard limit, or for an optional action while shedding. */
  readonly allowed: boolean;
  /** Optional heavy paths should be skipped (also the cue to switch voice provider). */
  readonly shedOptional: boolean;
  /** A limit exists, is on, and the master switch is on. */
  readonly enforced: boolean;
  readonly used: number;
  readonly softLimit: number | null;
  readonly hardLimit: number | null;
}

export interface UsageCheckRequest extends UsageKey {
  readonly scope?: string;
  /** Amount the caller is about to use; counted against the limits. */
  readonly amount?: number;
  /** True for paths that can be skipped when usage is high (uploads, extra voice joins). */
  readonly optional?: boolean;
}

export interface UsageOverviewRow {
  readonly source: UsageSource;
  readonly decision: UsageDecision;
}

export interface UsageOverview {
  readonly settings: UsageSettings;
  readonly rows: readonly UsageOverviewRow[];
  readonly capturedAtUtcMs: number;
}

/** Answers "is this metric of this provider over its limit?" from cached settings and counters. */
export interface UsageEvaluator {
  check(request: UsageCheckRequest): Promise<UsageDecision>;
  overview(): Promise<UsageOverview>;
  /** Drops cached settings and counters, for example after an admin change. */
  invalidate(): void;
}

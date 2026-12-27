import { field } from "../../../entities/session/json";
import { bytesFromGb, gbText } from "../../../entities/storage/size";

export type Row = {
  readonly scope: string;
  readonly provider: string;
  readonly metric: string;
  readonly label: string;
  readonly unit: string;
  /** `current`: what is stored now, not a count of a day or month. */
  readonly window: "day" | "month" | "current";
  readonly used: number;
  readonly state: "ok" | "soft" | "hard";
};

/** What is in one row's boxes. */
export type Boxes = { readonly soft: string; readonly hard: string; readonly on: boolean };
export type Switches = { readonly limitsEnabled: boolean; readonly protectionEnabled: boolean; readonly cacheSeconds: string; readonly flushIntervalSeconds: string };
export type Draft = { readonly switches: Switches; readonly rows: Readonly<Record<string, Boxes>> };
export type Preset = {
  readonly id: string;
  readonly name: string;
  readonly checkedOn: string;
  readonly sourceUrl: string;
  /** Every number of the plan is the one in force now. */
  readonly inUse: boolean;
  /** Sent back with a choice, so it applies to the numbers shown. */
  readonly version: string;
  /** Published numbers that changed since this plan's were taken, in words. */
  readonly changes: readonly string[];
  /** A voice plan for a service this site has no keys for. */
  readonly voiceNotSetUp: boolean;
};
type Bounds = { readonly min?: number; readonly max?: number };
export type Ranges = { readonly cacheSeconds: Bounds | undefined; readonly flushIntervalSeconds: Bounds | undefined };
export type Usage = { readonly rows: readonly Row[]; readonly presets: readonly Preset[]; readonly draft: Draft; readonly shipped: Switches | null; readonly ranges: Ranges };

/** The scope limits are saved under when none is stored yet (the one the presets use). */
const SCOPE = "site";

export const idOf = (row: { readonly provider: string; readonly metric: string }): string => `${row.provider}|${row.metric}`;

const PROVIDERS: Readonly<Record<string, string>> = {
  "cloudflare-workers": "Cloudflare Workers",
  "cloudflare-d1": "Cloudflare D1",
  cloudflare: "Cloudflare",
  daily: "Daily",
  livekit: "LiveKit",
  turso: "Turso",
  libsql: "database",
  node: "your server",
  "object-storage": "file storage",
};
export const providerName = (id: string): string => PROVIDERS[id] ?? id;

/** A current total already says whose it is in its label; its provider id means nothing to a person. */
export const titleOf = (row: Row): string => (row.window === "current" ? row.label : `${row.label} (${providerName(row.provider)})`);

const windowOf = (value: unknown): Row["window"] => (value === "month" || value === "current" ? value : "day");

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number => (typeof value === "number" ? value : 0);
const box = (value: unknown): string => (typeof value === "number" ? String(value) : "");
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

function rowOf(entry: unknown, stored: ReadonlyMap<string, unknown>): Row {
  const source = field(entry, "source");
  const [provider, metric] = [text(field(source, "provider")), text(field(source, "metric"))];
  const state = field(entry, "decision", "state");
  return {
    scope: text(field(stored.get(idOf({ provider, metric })), "scope")) || SCOPE,
    provider,
    metric,
    label: text(field(source, "label")),
    unit: text(field(source, "unit")),
    window: windowOf(field(source, "window")),
    used: count(field(entry, "decision", "used")),
    state: state === "soft" || state === "hard" ? state : "ok",
  };
}

/** Byte limits are saved in bytes and typed in GB. */
const inBytes = (row: Row | undefined): boolean => row?.unit === "bytes";

function boxesOf(limit: unknown, row: Row): Boxes {
  const shown = (value: unknown): string => (inBytes(row) && typeof value === "number" ? gbText(value) : box(value));
  return { soft: shown(field(limit, "softLimit")), hard: shown(field(limit, "hardLimit")), on: field(limit, "enabled") !== false };
}

const switchesOf = (settings: unknown): Switches => ({
  limitsEnabled: field(settings, "limitsEnabled") === true,
  protectionEnabled: field(settings, "protectionEnabled") === true,
  cacheSeconds: box(field(settings, "cacheSeconds")),
  flushIntervalSeconds: box(field(settings, "flushIntervalSeconds")),
});

function boundsOf(range: unknown): Bounds | undefined {
  const [min, max] = [field(range, "min"), field(range, "max")];
  return typeof min === "number" && typeof max === "number" ? { min, max } : undefined;
}

/** Reads `GET /api/admin/usage`; null when the answer has another shape. */
const VOICE_PROVIDERS: ReadonlySet<string> = new Set(["cloudflare", "daily", "livekit"]);

const amount = (value: unknown, unit: string): string =>
  typeof value !== "number" ? "none" : unit === "bytes" ? `${gbText(value)} GB` : value.toLocaleString("en-US");

/** One changed number, for example "Voice minutes a month: stop at 8,000 (was 10,000)". */
function changeText(change: unknown): string {
  const unit = text(field(change, "unit"));
  const kind = field(change, "kind") === "warn" ? "warn at" : "stop at";
  const span = field(change, "window") === "month" ? "a month" : "a day";
  return `${text(field(change, "label"))} ${span}: ${kind} ${amount(field(change, "to"), unit)} (was ${amount(field(change, "from"), unit)})`;
}

function presetsOf(body: unknown): readonly Preset[] {
  const setUp = field(body, "voiceProviders");
  const missing = (provider: string): boolean => VOICE_PROVIDERS.has(provider) && Array.isArray(setUp) && !setUp.includes(provider);
  return list(field(body, "presets")).map((p) => ({
    id: text(field(p, "id")),
    name: text(field(p, "name")),
    checkedOn: text(field(p, "checkedOn")),
    sourceUrl: text(field(p, "sourceUrl")),
    inUse: field(p, "inUse") === true,
    version: text(field(p, "version")),
    changes: list(field(p, "changes")).map(changeText),
    voiceNotSetUp: missing(text(field(p, "provider"))),
  }));
}

export function parseUsage(body: unknown): Usage | null {
  const rows = field(body, "overview", "rows");
  const settings = field(body, "overview", "settings");
  if (!Array.isArray(rows) || settings === undefined) return null;
  const stored = new Map(list(field(body, "limits")).map((limit) => [idOf({ provider: text(field(limit, "provider")), metric: text(field(limit, "metric")) }), limit]));
  const parsed = rows.map((entry: unknown) => rowOf(entry, stored));
  const presets = presetsOf(body);
  const shipped = field(body, "defaults");
  const ranges = { cacheSeconds: boundsOf(field(body, "ranges", "cacheSeconds")), flushIntervalSeconds: boundsOf(field(body, "ranges", "flushIntervalSeconds")) };
  return { rows: parsed, presets, ranges, shipped: shipped === undefined ? null : switchesOf(shipped), draft: { switches: switchesOf(settings), rows: Object.fromEntries(parsed.map((row) => [idOf(row), boxesOf(stored.get(idOf(row)), row)])) } };
}

/** A whole number from 0, `null` for an empty box, `undefined` for anything else. */
function whole(value: string): number | null | undefined {
  if (value.trim() === "") return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

export type Problems = Readonly<Record<string, string>>;

/** A number of GB as bytes, `null` for an empty box, `undefined` for anything else. */
function gigabytes(value: string): number | null | undefined {
  if (value.trim() === "") return null;
  return bytesFromGb(value) ?? undefined;
}

function limitsOf(boxes: Boxes, row: Row): { readonly softLimit: number | null; readonly hardLimit: number | null } | string {
  const read = inBytes(row) ? gigabytes : whole;
  const [softLimit, hardLimit] = [read(boxes.soft), read(boxes.hard)];
  if (softLimit === undefined || hardLimit === undefined) return `Enter ${inBytes(row) ? "numbers" : "whole numbers"}, or leave a box empty for no limit.`;
  if (softLimit !== null && hardLimit !== null && softLimit > hardLimit) return "The first number must not be higher than the stop number.";
  return { softLimit, hardLimit };
}

const sameBoxes = (a: Boxes, b: Boxes | undefined): boolean => b !== undefined && a.soft === b.soft && a.hard === b.hard && a.on === b.on;

export const sameDraft = (a: Draft, b: Draft): boolean =>
  (Object.keys(a.switches) as (keyof Switches)[]).every((key) => a.switches[key] === b.switches[key]) && Object.entries(a.rows).every(([id, boxes]) => sameBoxes(boxes, b.rows[id]));

/** The save: the switches, and a limit for each row that changed. `problems` is by row id, or "switches". */
export function bodyOf(rows: readonly Row[], draft: Draft, saved: Draft): { readonly body: unknown; readonly problems: Problems } {
  const problems: Record<string, string> = {};
  const [cacheSeconds, flushIntervalSeconds] = [whole(draft.switches.cacheSeconds), whole(draft.switches.flushIntervalSeconds)];
  if (typeof cacheSeconds !== "number" || typeof flushIntervalSeconds !== "number") problems["switches"] = "Enter a whole number of seconds.";
  const upsertLimits = rows.flatMap((row) => {
    const boxes = draft.rows[idOf(row)];
    if (boxes === undefined || sameBoxes(boxes, saved.rows[idOf(row)])) return [];
    const limits = limitsOf(boxes, row);
    if (typeof limits === "string") {
      problems[idOf(row)] = limits;
      return [];
    }
    return [{ scope: row.scope, provider: row.provider, metric: row.metric, ...limits, enabled: boxes.on }];
  });
  return { body: { settings: { ...draft.switches, cacheSeconds, flushIntervalSeconds }, upsertLimits }, problems };
}

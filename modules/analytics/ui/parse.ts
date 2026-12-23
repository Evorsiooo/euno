import { field } from "../../../app/entities/session/json";

export type Region = { readonly area: string; readonly offsetHours: number; readonly hours: number };

export type Figures = {
  readonly peak: number;
  readonly peakAtUtcMs: number | null;
  readonly hours: number;
  readonly regions: readonly Region[];
};

const count = (value: unknown): number | null => (typeof value === "number" && value >= 0 ? value : null);

function regionOf(value: unknown): Region | null {
  const area = field(value, "area");
  const offset = field(value, "offsetHours");
  const hours = count(field(value, "hours"));
  return typeof area === "string" && typeof offset === "number" && hours !== null ? { area, offsetHours: offset, hours } : null;
}

export function figuresOf(body: unknown): Figures | null {
  const peak = count(field(body, "peak"));
  const hours = count(field(body, "hours"));
  const regions = field(body, "regions");
  const peakAt = field(body, "peakAtUtcMs");
  if (peak === null || hours === null || !Array.isArray(regions)) return null;
  return {
    peak,
    hours,
    peakAtUtcMs: typeof peakAt === "number" ? peakAt : null,
    regions: regions.map(regionOf).filter((region): region is Region => region !== null),
  };
}

export function nowOf(body: unknown): { readonly now: number; readonly refreshSeconds: number } | null {
  const now = count(field(body, "now"));
  const refreshSeconds = count(field(body, "refreshSeconds"));
  return now === null || refreshSeconds === null || refreshSeconds === 0 ? null : { now, refreshSeconds };
}

/** Small numbers keep one decimal, so a new station does not read "0 hours" after twenty minutes. */
export function hoursText(hours: number): string {
  return (hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10).toLocaleString();
}

export function placeText({ area, offsetHours }: Region): string {
  const offset = offsetHours === 0 ? "UTC" : `UTC${offsetHours > 0 ? "+" : "−"}${Math.abs(offsetHours)}`;
  return `${area === "Other" ? "Elsewhere" : area} (${offset})`;
}

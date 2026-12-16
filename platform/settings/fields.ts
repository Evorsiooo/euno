import { z } from "zod";

/**
 * One admin setting: its seed default and the bounds it must stay inside.
 * The default is only where a fresh install starts; the admin replaces it.
 * The bounds are safety limits so a typo cannot break the app (for example a
 * timeout of zero), not product limits.
 */
export interface FieldSpec<T> {
  readonly default: T;
  readonly schema: z.ZodType<T>;
}

/** A whole number from `min` to `max`. */
export function int(def: number, min: number, max: number): FieldSpec<number> {
  return { default: def, schema: z.number().int().min(min).max(max) };
}

/** A number (not necessarily whole) from `min` to `max`. */
export function num(def: number, min: number, max: number): FieldSpec<number> {
  return { default: def, schema: z.number().min(min).max(max) };
}

/** Short text of `min` to `max` characters after trimming (a station name, for example). */
export function text(def: string, min: number, max: number): FieldSpec<string> {
  return { default: def, schema: z.string().trim().min(min).max(max) };
}

/** A time zone name the runtime knows (for example `Europe/Paris`). */
export function timeZone(def: string): FieldSpec<string> {
  const known = (name: string): boolean => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: name });
      return true;
    } catch {
      return false;
    }
  };
  return { default: def, schema: z.string().max(64).refine(known) };
}

/** On or off. */
export function flag(def: boolean): FieldSpec<boolean> {
  return { default: def, schema: z.boolean() };
}

/** A short list of ids (provider ids, for example), without repeats. */
export function idList(def: readonly string[], maxItems: number): FieldSpec<readonly string[]> {
  return {
    default: def,
    schema: z
      .array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/))
      .max(maxItems)
      .refine((list) => new Set(list).size === list.length)
      .readonly(),
  };
}

/**
 * A short list of web origins (`https://example.com`, with an optional port), without repeats.
 * Each entry must be exactly an origin: no path, query, wildcard or trailing slash.
 */
export function originList(def: readonly string[], maxItems: number): FieldSpec<readonly string[]> {
  const isOrigin = (value: string): boolean => {
    try {
      const url = new URL(value);
      return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
    } catch {
      return false;
    }
  };
  return {
    default: def,
    schema: z
      .array(z.string().max(255).refine(isOrigin))
      .max(maxItems)
      .refine((list) => new Set(list).size === list.length)
      .readonly(),
  };
}

/** A short list of whole numbers from `min` to `max`, without repeats. */
export function intList(def: readonly number[], min: number, max: number, maxItems: number): FieldSpec<readonly number[]> {
  return {
    default: def,
    schema: z
      .array(z.number().int().min(min).max(max))
      .max(maxItems)
      .refine((list) => new Set(list).size === list.length)
      .readonly(),
  };
}

type Fields = Readonly<Record<string, FieldSpec<unknown>>>;

/** The settings object a group's fields describe. */
export type GroupValues<F extends Fields> = { readonly [K in keyof F]: F[K] extends FieldSpec<infer T> ? T : never };

/** A named group of settings stored and edited together. */
export interface SettingsGroup<T> {
  /** Storage key and URL segment. */
  readonly key: string;
  /** Whether the browser needs these values to play or mix (shown by the public read). */
  readonly audience: "public" | "admin";
  readonly defaults: T;
  /** Strict: unknown fields, wrong types and out-of-range values are all rejected. */
  readonly schema: z.ZodType<T>;
}

/**
 * Builds a group from its field specs. `check` adds rules that tie fields
 * together (for example "minimum is not above maximum") and returns `true` when
 * the values are fine.
 */
export function defineGroup<F extends Fields>(
  key: string,
  audience: "public" | "admin",
  fields: F,
  check?: (values: GroupValues<F>) => boolean,
): SettingsGroup<GroupValues<F>> {
  const shape: Record<string, z.ZodType<unknown>> = {};
  const defaults: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(fields)) {
    shape[name] = spec.schema;
    defaults[name] = spec.default;
  }
  const base = z.object(shape).strict() as unknown as z.ZodType<GroupValues<F>>;
  const schema = check === undefined ? base : base.refine(check);
  return { key, audience, defaults: defaults as GroupValues<F>, schema };
}

/** A request limit: at most `maxRequests` per `windowSeconds`, per visitor or user. */
export interface RateLimitValue {
  readonly maxRequests: number;
  readonly windowSeconds: number;
}

/**
 * Lowest request count an admin may save. A limit of 1 in a day could lock the admin out of
 * the settings routes with only a database edit as recovery, so a small floor is enforced.
 */
export const RATE_LIMIT_MIN_REQUESTS = 5;

export function rate(maxRequests: number, windowSeconds: number): FieldSpec<RateLimitValue> {
  return {
    default: { maxRequests, windowSeconds },
    schema: z
      .object({ maxRequests: z.number().int().min(RATE_LIMIT_MIN_REQUESTS).max(1_000_000), windowSeconds: z.number().int().min(1).max(86_400) })
      .strict(),
  };
}

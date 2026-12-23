import { field } from "../session/json";

/** One setting as the form draws it. */
export type Field = {
  readonly name: string;
  readonly kind: "flag" | "number" | "text" | "choice" | "words" | "numbers" | "rate";
  readonly whole: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly options?: readonly string[];
  /** The ranges of a request limit's two boxes. */
  readonly parts?: Readonly<Record<RatePart, Bounds>>;
};

export const RATE_PARTS = ["maxRequests", "windowSeconds"] as const;
type RatePart = (typeof RATE_PARTS)[number];
type Bounds = { readonly min?: number; readonly max?: number };

/** What is in the boxes: text, or on and off for a switch. A request limit has two boxes. */
export type Form = Readonly<Record<string, string | boolean>>;

const numberOf = (value: unknown): number | undefined => (typeof value === "number" && Math.abs(value) < Number.MAX_SAFE_INTEGER ? value : undefined);

function kindOf(schema: unknown): Pick<Field, "kind" | "whole" | "options"> | null {
  const options = field(schema, "enum");
  if (Array.isArray(options)) return { kind: "choice", whole: false, options: options.filter((o): o is string => typeof o === "string") };
  const type = field(schema, "type");
  if (type === "boolean") return { kind: "flag", whole: false };
  if (type === "integer" || type === "number") return { kind: "number", whole: type === "integer" };
  if (type === "string") return { kind: "text", whole: false };
  if (type === "array") {
    const item = field(schema, "items", "type");
    if (item === "string") return { kind: "words", whole: false };
    return item === "integer" ? { kind: "numbers", whole: true } : null;
  }
  return field(schema, "properties", "maxRequests") === undefined ? null : { kind: "rate", whole: true };
}

function boundsOf(schema: unknown): Bounds {
  const [min, max] = [numberOf(field(schema, "minimum")), numberOf(field(schema, "maximum"))];
  return { ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) };
}

const outOf = (value: number, { min, max }: Bounds): boolean => (min !== undefined && value < min) || (max !== undefined && value > max);

/** The fields of one group, from the server's description. A kind the form cannot draw is left out, and so keeps its value. */
export function parseFields(described: unknown): readonly Field[] {
  if (typeof described !== "object" || described === null) return [];
  return Object.entries(described).flatMap(([name, schema]) => {
    const kind = kindOf(schema);
    if (kind === null) return [];
    const parts = kind.kind === "rate" ? { parts: { maxRequests: boundsOf(field(schema, "properties", "maxRequests")), windowSeconds: boundsOf(field(schema, "properties", "windowSeconds")) } } : {};
    return [{ name, ...kind, ...boundsOf(schema), ...parts }];
  });
}

const boxes = (value: unknown): string => (Array.isArray(value) ? value.join(", ") : typeof value === "string" || typeof value === "number" ? String(value) : "");

export function toForm(fields: readonly Field[], values: unknown): Form {
  return Object.fromEntries(
    fields.flatMap((f): [string, string | boolean][] => {
      const value = field(values, f.name);
      if (f.kind === "flag") return [[f.name, value === true]];
      if (f.kind === "rate") return ["maxRequests", "windowSeconds"].map((part) => [`${f.name}:${part}`, boxes(field(value, part))]);
      return [[f.name, boxes(value)]];
    }),
  );
}

function numberFrom(text: string | boolean | undefined, whole: boolean): number | null {
  if (typeof text !== "string" || text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) && (!whole || Number.isInteger(value)) ? value : null;
}

const listFrom = (text: string | boolean | undefined): string[] => String(text ?? "").split(/[,\n]/).map((part) => part.trim()).filter((part) => part !== "");

/** One setting's value from its boxes, or `undefined` when what was typed cannot be read. */
function valueOf(f: Field, form: Form): unknown {
  if (f.kind === "flag") return form[f.name] === true;
  if (f.kind === "number") return numberFrom(form[f.name], f.whole) ?? undefined;
  if (f.kind === "words") return listFrom(form[f.name]);
  if (f.kind === "numbers") {
    const list = listFrom(form[f.name]).map((part) => numberFrom(part, true));
    return list.includes(null) ? undefined : list;
  }
  if (f.kind === "rate") {
    const [maxRequests, windowSeconds] = [numberFrom(form[`${f.name}:maxRequests`], true), numberFrom(form[`${f.name}:windowSeconds`], true)];
    return maxRequests === null || windowSeconds === null ? undefined : { maxRequests, windowSeconds };
  }
  return String(form[f.name] ?? "");
}

/** The whole group to save: the saved values with what was typed over them. `bad` names the boxes that cannot be read. */
export function toBody(fields: readonly Field[], form: Form, saved: unknown): { readonly body: Readonly<Record<string, unknown>>; readonly bad: readonly string[] } {
  const typed = fields.map((f) => [f.name, valueOf(f, form)] as const);
  const outside = (name: string, value: unknown): boolean => {
    const f = fields.find((candidate) => candidate.name === name);
    if (f?.parts !== undefined) return RATE_PARTS.some((part) => outOf(Number(field(value, part)), f.parts![part]));
    return typeof value === "number" && f !== undefined && outOf(value, f);
  };
  const bad = typed.filter(([name, value]) => value === undefined || outside(name, value)).map(([name]) => name);
  return { body: { ...(saved as Readonly<Record<string, unknown>>), ...Object.fromEntries(typed) }, bad };
}

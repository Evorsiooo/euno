import { field } from "../../../entities/session/json";

/** The usage metric a voice provider counts against its allowance (ADR 0003, decision 5). */
export const VOICE_METRIC = "voice.minutes";
/** The scope the admin's usage limits are saved under (the same one the presets use). */
export const USAGE_SCOPE = "site";

/** Names for the providers Euno knows. An id this list does not know is shown as it is. */
const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  cloudflare: "Cloudflare",
  daily: "Daily",
  livekit: "LiveKit",
};

/** What the admin should know about a provider before using it. */
const PROVIDER_NOTES: Readonly<Record<string, string>> = {
  daily: "When a call fails, Daily's code in a listener's browser sends Daily an error report with browser details.",
};

export function providerNote(id: string): string | null {
  return PROVIDER_NOTES[id] ?? null;
}

export function providerName(id: string): string {
  return PROVIDER_NAMES[id] ?? id;
}

/**
 * The `voice` group as the server sent it. Fields this page does not show (timeouts, join life and so on, they live on the Advanced
 * page) are kept as they are and sent back unchanged, because a save replaces the whole group.
 */
export type VoiceGroup = {
  readonly raw: Readonly<Record<string, unknown>>;
  readonly autoSwitch: boolean;
  readonly pauseListenersWhenExhausted: boolean;
  readonly prepareAtPercent: number;
  readonly priority: readonly string[];
};

export function voiceGroupFromSettings(settings: unknown): VoiceGroup | null {
  if (typeof settings !== "object" || settings === null) return null;
  const autoSwitch = field(settings, "autoSwitch");
  const pause = field(settings, "pauseListenersWhenExhausted");
  const percent = field(settings, "prepareAtPercent");
  const priority = field(settings, "priority");
  if (
    typeof autoSwitch !== "boolean" ||
    typeof pause !== "boolean" ||
    typeof percent !== "number"
  )
    return null;
  if (
    !Array.isArray(priority) ||
    !priority.every((id): id is string => typeof id === "string")
  )
    return null;
  return {
    raw: settings as Record<string, unknown>,
    autoSwitch,
    pauseListenersWhenExhausted: pause,
    prepareAtPercent: percent,
    priority,
  };
}

/** One provider with its usage this month and its limits (a limit that is not set is null). */
export type ProviderUsage = {
  readonly id: string;
  /** Minutes counted so far in the provider's window (an estimate). */
  readonly used: number;
  readonly allowance: number | null;
  readonly switchAt: number | null;
  /** How often the provider's allowance starts again. */
  readonly window: "day" | "month";
  /** Kept from the stored limit, so saving here does not switch a limit on or off. */
  readonly enabled: boolean;
};

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Usage is counted for every provider Euno knows; only those set up on the host are listed. */
const onlySetUp = <T extends { readonly id: string }>(providers: readonly T[], setUp: unknown): readonly T[] => (Array.isArray(setUp) ? providers.filter((p) => setUp.includes(p.id)) : providers);

/** Reads the admin usage answer: every provider that counts voice minutes, with its current limit. Null when the shape is wrong. */
export function providersFromUsage(
  answer: unknown,
): readonly ProviderUsage[] | null {
  const rows = field(answer, "overview", "rows");
  const limits = field(answer, "limits");
  if (!Array.isArray(rows) || !Array.isArray(limits)) return null;
  const out: ProviderUsage[] = [];
  for (const row of rows as unknown[]) {
    const source = field(row, "source");
    const decision = field(row, "decision");
    if (field(source, "metric") !== VOICE_METRIC) continue;
    const id = field(source, "provider");
    const used = field(decision, "used");
    if (typeof id !== "string" || !isCount(used)) return null;
    const limit = (limits as unknown[]).find(
      (l) =>
        field(l, "provider") === id &&
        field(l, "metric") === VOICE_METRIC &&
        field(l, "scope") === USAGE_SCOPE,
    );
    const allowance = field(limit, "hardLimit");
    const switchAt = field(limit, "softLimit");
    const enabled = field(limit, "enabled");
    out.push({
      id,
      used,
      window: field(source, "window") === "day" ? "day" : "month",
      allowance: isCount(allowance) ? allowance : null,
      switchAt: isCount(switchAt) ? switchAt : null,
      enabled: typeof enabled === "boolean" ? enabled : true,
    });
  }
  return onlySetUp(out, field(answer, "voiceProviders"));
}

/** The providers in the order the admin set, then any provider not in that list (those are tried last). */
export function orderProviders<T extends { readonly id: string }>(
  priority: readonly string[],
  providers: readonly T[],
): readonly T[] {
  const first = priority.flatMap((id) => providers.filter((p) => p.id === id));
  return [...first, ...providers.filter((p) => !priority.includes(p.id))];
}

/** The order to save: the listed providers in their new order, in the places the saved order gives them, and the others (not set up) left where they are. */
export function mergeOrder(saved: readonly string[], listed: readonly string[]): readonly string[] {
  const queue = [...listed];
  const merged = saved.map((id) => (listed.includes(id) ? (queue.shift() ?? id) : id));
  return [...merged, ...queue];
}

/** Moves the item at `index` one place up (-1) or down (1). At either end it stays where it is. */
export function moveItem<T>(
  items: readonly T[],
  index: number,
  direction: -1 | 1,
): readonly T[] {
  const target = index + direction;
  const moving = items[index];
  const other = items[target];
  if (moving === undefined || other === undefined) return items;
  const next = [...items];
  next[index] = other;
  next[target] = moving;
  return next;
}

/** A minutes box as typed: empty means "no limit" (null), whole digits are a number, anything else is not valid (undefined). */
export function minutesFromText(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  if (!/^\d{1,12}$/.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : undefined;
}

/** What a provider row holds while the admin types. */
export type ProviderDraft = {
  readonly id: string;
  readonly allowance: string;
  readonly switchAt: string;
};

export function draftsFrom(
  providers: readonly ProviderUsage[],
): readonly ProviderDraft[] {
  return providers.map((p) => ({
    id: p.id,
    allowance: p.allowance === null ? "" : String(p.allowance),
    switchAt: p.switchAt === null ? "" : String(p.switchAt),
  }));
}

/** The message under a row that cannot be saved, or null. The server checks the same rules. */
export function draftProblem(draft: ProviderDraft): string | null {
  const allowance = minutesFromText(draft.allowance);
  const switchAt = minutesFromText(draft.switchAt);
  if (allowance === undefined || switchAt === undefined)
    return "Enter a whole number of minutes, or leave it empty.";
  if (allowance !== null && switchAt !== null && switchAt > allowance)
    return "The switch point cannot be above the allowance.";
  return null;
}

/** The body for `PUT /api/admin/usage`: one limit for each provider whose numbers changed. */
export function limitsBody(
  drafts: readonly ProviderDraft[],
  providers: readonly ProviderUsage[],
) {
  const upsertLimits = drafts.flatMap((draft) => {
    const current = providers.find((p) => p.id === draft.id);
    const allowance = minutesFromText(draft.allowance);
    const switchAt = minutesFromText(draft.switchAt);
    if (
      current === undefined ||
      allowance === undefined ||
      switchAt === undefined
    )
      return [];
    if (current.allowance === allowance && current.switchAt === switchAt)
      return [];
    return [
      {
        scope: USAGE_SCOPE,
        provider: draft.id,
        metric: VOICE_METRIC,
        softLimit: switchAt,
        hardLimit: allowance,
        enabled: current.enabled,
      },
    ];
  });
  return { upsertLimits };
}

/** The body for `PUT /api/admin/settings/voice`: the whole group, with only the page's own fields replaced. */
export function voiceBody(
  group: VoiceGroup,
  edit: {
    autoSwitch: boolean;
    pauseListenersWhenExhausted: boolean;
    prepareAtPercent: number;
    priority: readonly string[];
  },
) {
  return { ...group.raw, ...edit };
}

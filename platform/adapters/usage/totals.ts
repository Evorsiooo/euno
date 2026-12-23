import type { UsageKey, UsageSource } from "../../contracts";

/**
 * Totals read from the app's own data when asked (stored bytes, for one), not counters that a window resets. Which
 * ones exist can change while the app runs, so they are listed each time instead of being declared in the registry.
 */
export interface UsageTotals {
  list(): Promise<readonly { readonly source: UsageSource; readonly used: number }[]>;
  /** The total right now, or null when this is not one of these. */
  read(key: UsageKey): Promise<number | null>;
}

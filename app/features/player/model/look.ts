/** How much the screen does while the player runs: the lighter quality levels draw less. */
import { useSyncExternalStore } from "react";
import type { DeviceTier } from "../../../../core";

let current: DeviceTier = "full";
const listeners = new Set<() => void>();

/** Below full quality nothing on the page moves: the stylesheet reads this mark. */
export function setPlayerLook(tier: DeviceTier, root: { toggleAttribute(name: string, on: boolean): unknown } | undefined = globalThis.document?.documentElement): void {
  root?.toggleAttribute("data-lighter", tier !== "full");
  if (tier === current) return;
  current = tier;
  for (const listener of [...listeners]) listener();
}

/** `true` on the full level: the only one that follows lyrics line by line (ADR 0001). */
export function useFullLook(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current === "full",
    () => true,
  );
}

/** `true` on the lightest level, where the screen is not redrawn as time passes. */
export function useStillScreen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current === "minimal",
    () => false,
  );
}

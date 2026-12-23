/**
 * Home's Now playing card and the bar say the same thing with the same Play. While the card is in sight the bar
 * steps aside, and the card opens Now playing itself.
 */
import { useSyncExternalStore } from "react";

let inSight = false;
const watchers = new Set<() => void>();
const openers = new Set<() => void>();

export function setCardInSight(next: boolean): void {
  if (next === inSight) return;
  inSight = next;
  watchers.forEach((tell) => tell());
}

function watch(tell: () => void): () => void {
  watchers.add(tell);
  return () => watchers.delete(tell);
}

export const useCardInSight = (): boolean => useSyncExternalStore(watch, () => inSight, () => false);

export function requestNowPlaying(): void {
  openers.forEach((open) => open());
}

export function onNowPlayingRequest(open: () => void): () => void {
  openers.add(open);
  return () => openers.delete(open);
}

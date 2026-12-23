/**
 * Whether this browser is speaking in the show (a listener on a call). The player then leaves the live voice alone: the
 * call already plays it, and a second connection would give the caller their own voice back.
 */
import { useSyncExternalStore } from "react";

let speaking = false;
const listeners = new Set<() => void>();

export function setOnCall(next: boolean): void {
  if (speaking === next) return;
  speaking = next;
  for (const listener of [...listeners]) listener();
}

export function useOnCall(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => speaking,
  );
}

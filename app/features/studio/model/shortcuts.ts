/**
 * Single-key shortcuts for the Live page: off until the DJ turns them on, listed there, and each key can be changed
 * (WCAG 2.1.4). The starting keys are a first draft that no working DJ has checked yet. Kept in this browser.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import { field } from "../../../entities/session/json";

/** Only the first nine pads have a key. */
export const PAD_KEYS = 9;

export type ShortcutAction = "mute" | "skip" | `pad-${number}`;
export type Shortcuts = { readonly on: boolean; readonly keys: Readonly<Record<string, string>> };

export const DEFAULT_SHORTCUTS: Shortcuts = {
  on: false,
  keys: { mute: "m", skip: "s", ...Object.fromEntries(Array.from({ length: PAD_KEYS }, (_, pad) => [`pad-${pad + 1}`, String(pad + 1)])) },
};

const STORE = "euno:shortcuts";

export function shortcutsFrom(text: string | null): Shortcuts {
  try {
    const value: unknown = JSON.parse(text ?? "null");
    const keys = Object.fromEntries(
      Object.entries(DEFAULT_SHORTCUTS.keys).map(([action, key]) => {
        const held = field(value, "keys", action);
        return [action, typeof held === "string" && held.length <= 1 ? held : key];
      }),
    );
    return { on: field(value, "on") === true, keys };
  } catch {
    return DEFAULT_SHORTCUTS;
  }
}

/** The action a key is already given to, other than `action`. */
export function takenBy(shortcuts: Shortcuts, action: ShortcutAction, key: string): string | null {
  return Object.entries(shortcuts.keys).find(([other, held]) => other !== action && held !== "" && held === key.toLowerCase())?.[0] ?? null;
}

let current: Shortcuts | null = null;
const listeners = new Set<() => void>();

function read(): Shortcuts {
  if (current === null) {
    try {
      current = shortcutsFrom(window.localStorage.getItem(STORE));
    } catch {
      current = DEFAULT_SHORTCUTS;
    }
  }
  return current;
}

export function saveShortcuts(next: Shortcuts): void {
  current = next;
  try {
    window.localStorage.setItem(STORE, JSON.stringify(next));
  } catch {
    // Storage blocked: the choice lasts until the page is closed.
  }
  listeners.forEach((listener) => listener());
}

export function useShortcuts(): Shortcuts {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read,
    () => DEFAULT_SHORTCUTS,
  );
}

/** Whether a key press is typing, part of another shortcut, or meant for an open dialog. */
export function isForSomethingElse(event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "repeat" | "target" | "defaultPrevented">): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.defaultPrevented) return true;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  // A focused mixer slider uses only arrows, Page, Home and End, so letters and digits still work there.
  return target.closest("input:not([type=range]), select, textarea, [contenteditable], [role=dialog], [role=alertdialog]") !== null;
}

/**
 * Whether this press is the key. A digit also answers to its place on the top row, so a keyboard that needs Shift
 * for digits (French, for one) does not need it here.
 */
export function isKey(event: Pick<KeyboardEvent, "key" | "code" | "shiftKey">, key: string): boolean {
  return event.key.toLowerCase() === key || (/^[0-9]$/.test(key) && !event.shiftKey && event.code === `Digit${key}`);
}

/** Runs `run` when the DJ presses the key of `action`. Returns the key while it works, for the control to show. */
export function useShortcut(action: ShortcutAction, run: () => void): string | null {
  const { on, keys } = useShortcuts();
  const key = on ? (keys[action] ?? "") : "";
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (key === "") return;
    const pressed = (event: KeyboardEvent) => {
      if (!isKey(event, key) || isForSomethingElse(event)) return;
      event.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", pressed);
    return () => window.removeEventListener("keydown", pressed);
  }, [key]);
  return key === "" ? null : key.toUpperCase();
}

/** The attributes a control with a shortcut shows. */
export const keyHint = (key: string | null): { title?: string; "aria-keyshortcuts"?: string } =>
  key === null ? {} : { title: `Shortcut: ${key}`, "aria-keyshortcuts": key };

import { useState } from "react";
import { TextField } from "../../../shared/ui/field";
import { Switch } from "../../../shared/ui/toggle";
import { Panel } from "../../../shared/ui/workspace";
import { PAD_KEYS, saveShortcuts, takenBy, useShortcuts, type ShortcutAction } from "../model/shortcuts";

const ACTIONS: readonly { readonly action: ShortcutAction; readonly label: string }[] = [
  { action: "mute", label: "Mute or unmute" },
  { action: "skip", label: "Skip" },
  ...Array.from({ length: PAD_KEYS }, (_, pad) => ({ action: `pad-${pad + 1}` as const, label: `Pad ${pad + 1}` })),
];

/** Turns single-key shortcuts on, lists them and lets each key be changed. */
export function ShortcutsSection() {
  const shortcuts = useShortcuts();
  const [clash, setClash] = useState<ShortcutAction | null>(null);
  const change = (action: ShortcutAction, typed: string) => {
    // The last character typed, so writing over a key replaces it.
    const key = typed.slice(-1).trim().toLowerCase();
    if (key !== "" && takenBy(shortcuts, action, key) !== null) return setClash(action);
    setClash(null);
    saveShortcuts({ ...shortcuts, keys: { ...shortcuts.keys, [action]: key } });
  };
  return (
    <Panel title="Shortcuts">
      <p className="text-fg-muted">Single keys that work on this page while you are live.</p>
      <Switch label="Shortcuts" checked={shortcuts.on} onCheckedChange={(on) => saveShortcuts({ ...shortcuts, on })} />
      {shortcuts.on ? (
        <ul aria-label="Keys" className="grid min-w-0 grid-cols-2 gap-3">
          {ACTIONS.map(({ action, label }) => (
            <li key={action} className="min-w-0">
              <TextField
                label={label}
                name={`key-${action}`}
                value={(shortcuts.keys[action] ?? "").toUpperCase()}
                onChange={(event) => change(action, event.target.value)}
                autoComplete="off"
                {...(clash === action ? { error: "That key is already used." } : {})}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

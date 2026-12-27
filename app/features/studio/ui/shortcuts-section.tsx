import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { TextField } from "../../../shared/ui/field";
import { Switch } from "../../../shared/ui/toggle";
import { PAD_KEYS, saveShortcuts, takenBy, useShortcuts, type ShortcutAction } from "../model/shortcuts";

const ACTIONS: readonly { readonly action: ShortcutAction; readonly label: string }[] = [
  { action: "mute", label: "Mute or unmute" },
  { action: "skip", label: "Skip" },
  ...Array.from({ length: PAD_KEYS }, (_, pad) => ({ action: `pad-${pad + 1}` as const, label: `Pad ${pad + 1}` })),
];

/** Turns single-key shortcuts on, lists them and lets each key be changed. */
function Keys() {
  const shortcuts = useShortcuts();
  const [clash, setClash] = useState<ShortcutAction | null>(null);
  const change = (action: ShortcutAction, typed: string) => {
    // The character that was added, wherever the caret was, so writing beside a key replaces it.
    const held = (shortcuts.keys[action] ?? "").toUpperCase();
    const added = held === "" ? typed : typed.replace(held, "");
    const key = added.slice(-1).trim().toLowerCase();
    if (key !== "" && takenBy(shortcuts, action, key) !== null) return setClash(action);
    setClash(null);
    saveShortcuts({ ...shortcuts, keys: { ...shortcuts.keys, [action]: key } });
  };
  return (
    <>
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
    </>
  );
}

/** The page bar's way to the shortcuts. Not on a phone, which has no keys to press. */
export function ShortcutsButton() {
  return (
    <span className="hidden shrink-0 tablet:flex">
      <Dialog trigger={<Button variant="quiet">Shortcuts</Button>} title="Keyboard shortcuts" description="Single keys that work on the Live page while you are live." closeLabel="Close">
        <Keys />
      </Dialog>
    </span>
  );
}

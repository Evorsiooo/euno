import { Button } from "./button";
import { ProgressBar } from "./progress";

/** A pad that plays something at a press: its name, its key, and how far it has got while it sounds. */
export function Pad({ label, empty, keyShortcut, progress, onPress }: { label: string; empty?: boolean; keyShortcut?: Readonly<Record<string, string>>; progress: number | null; onPress: () => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <Button className="min-h-16 w-full flex-1" disabled={empty === true} {...keyShortcut} onClick={onPress}>
        {label}
      </Button>
      {progress === null ? null : <ProgressBar label="Playing" value={Math.min(100, Math.max(0, progress))} />}
    </li>
  );
}

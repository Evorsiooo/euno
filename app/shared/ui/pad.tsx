import { Button } from "./button";
import { ProgressBar } from "./progress";

/** A pad that plays something at a press: its name, its key, and how far it has got while it sounds. */
export function Pad({ label, empty, keyShortcut, progress, onPress }: { label: string; empty?: boolean; keyShortcut?: Readonly<Record<string, string>>; progress: number | null; onPress: () => void }) {
  return (
    <li className="relative flex min-w-0 flex-col">
      <Button className="w-full min-w-0 flex-1" disabled={empty === true} {...keyShortcut} onClick={onPress}>
        <span className="min-w-0 leading-tight break-anywhere" title={label}>
          {label}
        </span>
      </Button>
      {progress === null ? null : (
        <span className="pointer-events-none absolute inset-x-1 bottom-0.5">
          <ProgressBar label="Playing" value={Math.min(100, Math.max(0, progress))} />
        </span>
      )}
    </li>
  );
}

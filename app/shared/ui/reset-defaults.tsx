import { Button } from "./button";

/** "Reset … to defaults": fills the form with the values the app ships with. "Save changes" still applies them. */
export function ResetDefaults({ page, onReset }: { page: string; onReset: () => void }) {
  return (
    <Button type="button" className="self-start" onClick={onReset}>
      Reset {page} to defaults
    </Button>
  );
}

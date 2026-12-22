import { Button } from "./button";
import { cx } from "./cx";

/** "Reset … to defaults": fills the form with the values the app ships with. "Save changes" still applies them. */
export function ResetDefaults({ page, onReset, className }: { page: string; onReset: () => void; className?: string }) {
  return (
    <Button type="button" className={cx("self-start", className)} onClick={onReset}>
      Reset {page} to defaults
    </Button>
  );
}

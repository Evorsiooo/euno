import { useCallback, useState, type ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";
import { useLeaveGuard } from "../../../shared/ui/use-leave-guard";

/** Remembers which forms hold unsaved changes and asks before the screen is left. */
export function useUnsaved(): { readonly setDirty: (key: string, dirty: boolean) => void; readonly question: ReactNode } {
  const [dirty, setAll] = useState<ReadonlySet<string>>(new Set());
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const setDirty = useCallback((key: string, on: boolean) => {
    setAll((current) => {
      if (current.has(key) === on) return current;
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  useLeaveGuard(dirty.size > 0, (carryOn) => setLeave(() => carryOn));
  const question = (
    <Dialog open={leave !== null} onOpenChange={(open) => (open ? undefined : setLeave(null))} title="Leave without saving?" description="Your changes have not been saved." closeLabel="Keep editing">
      <Button
        variant="danger"
        className="self-start"
        onClick={() => {
          setLeave(null);
          leave?.();
        }}
      >
        Leave without saving
      </Button>
    </Dialog>
  );
  return { setDirty, question };
}

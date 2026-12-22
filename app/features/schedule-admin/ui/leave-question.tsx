import { Button } from "../../../shared/ui/button";

/** Asked before closing a form with unsaved changes. The safe choice has the focus. */
export function LeaveQuestion({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  return (
    <div role="group" aria-label="Leave without saving?" className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
      <p role="alert" className="min-w-0 flex-1 break-anywhere">
        Your changes to this show are not saved.
      </p>
      <Button variant="danger" onClick={onLeave}>
        Leave without saving
      </Button>
      <Button autoFocus onClick={onStay}>
        Keep editing
      </Button>
    </div>
  );
}

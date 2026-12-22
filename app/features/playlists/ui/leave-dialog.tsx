import { Button } from "../../../shared/ui/button";
import { Dialog } from "../../../shared/ui/dialog";

export function LeaveDialog({ open, onStay, onLeave }: { open: boolean; onStay: () => void; onLeave: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onStay())} title="Leave without saving?" description="Your changes to the details are not saved." closeLabel="Keep editing">
      <Button variant="danger" onClick={onLeave} className="self-start">
        Leave without saving
      </Button>
    </Dialog>
  );
}

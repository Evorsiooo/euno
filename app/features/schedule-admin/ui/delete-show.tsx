import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog, Dialog } from "../../../shared/ui/dialog";
import { dayLabel, dayOf } from "../model/calendar";

export type DeleteScope = "all" | "one" | "later";

/** Deleting asks first. A repeating show asks which airings to remove (ux-spec 5.4). */
export function DeleteShow({ title, repeats, date, onDelete }: { title: string; repeats: boolean; date: string; onDelete: (scope: DeleteScope) => void }) {
  // The dialog closes on a choice, so a failure message on the form is never hidden behind it.
  const [open, setOpen] = useState(false);
  const choose = (scope: DeleteScope) => {
    setOpen(false);
    onDelete(scope);
  };
  const trigger = <Button variant="danger">Delete show</Button>;
  if (!repeats) {
    return <ConfirmDialog trigger={trigger} title={`Delete "${title}"?`} description="It is removed from the schedule." confirmLabel="Delete show" cancelLabel="Keep show" onConfirm={() => onDelete("all")} />;
  }
  return (
    <Dialog trigger={trigger} open={open} onOpenChange={setOpen} title={`Delete "${title}"?`} description={`This show repeats. You picked ${dayLabel(dayOf(date))}.`} closeLabel="Keep show">
      <div className="flex flex-wrap gap-3">
        <Button variant="danger" onClick={() => choose("one")}>
          Only this one
        </Button>
        <Button variant="danger" onClick={() => choose("later")}>
          This and all later ones
        </Button>
      </div>
    </Dialog>
  );
}

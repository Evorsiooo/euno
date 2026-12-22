import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { dayLabel, dayOf } from "../model/calendar";

export type DeleteScope = "all" | "one" | "later";

/** Deleting asks first. A repeating show asks which airings to remove, in place (ux-spec 5.4). */
export function DeleteShow({ title, repeats, date, onDelete }: { title: string; repeats: boolean; date: string; onDelete: (scope: DeleteScope) => void }) {
  // The question closes on a choice, so a failure message is never hidden behind it.
  const [asking, setAsking] = useState(false);
  const choose = (scope: DeleteScope) => {
    setAsking(false);
    onDelete(scope);
  };
  if (!repeats) {
    const trigger = <Button variant="danger">Delete show</Button>;
    return <ConfirmDialog trigger={trigger} title={`Delete "${title}"?`} description="It is removed from the schedule." confirmLabel="Delete show" cancelLabel="Keep show" onConfirm={() => onDelete("all")} />;
  }
  if (!asking) {
    return (
      <Button variant="danger" onClick={() => setAsking(true)}>
        Delete show
      </Button>
    );
  }
  return (
    <div role="group" aria-label={`Delete "${title}"?`} className="flex min-w-0 basis-full flex-wrap items-center gap-2">
      <p className="basis-full break-anywhere">This show repeats. You picked {dayLabel(dayOf(date))}.</p>
      <Button variant="danger" onClick={() => choose("one")}>
        Only this one
      </Button>
      <Button variant="danger" onClick={() => choose("later")}>
        This and all later ones
      </Button>
      <Button autoFocus onClick={() => setAsking(false)}>
        Keep show
      </Button>
    </div>
  );
}

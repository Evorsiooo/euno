import { Button } from "./button";
import { Dialog } from "./dialog";

type Props = {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
  /** Said instead of the usual words when something else is at stake, such as running uploads. */
  words?: { readonly title: string; readonly description: string; readonly keep: string; readonly go: string } | undefined;
};

const UNSAVED = { title: "Leave without saving?", description: "Your changes have not been saved.", keep: "Keep editing", go: "Leave without saving" };

/** The one question asked before unsaved typing is left behind. */
export function LeaveDialog({ open, onStay, onLeave, words = UNSAVED }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onStay())} title={words.title} description={words.description} closeLabel={words.keep}>
      <Button variant="danger" className="self-start" onClick={onLeave}>
        {words.go}
      </Button>
    </Dialog>
  );
}

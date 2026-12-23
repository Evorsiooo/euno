import { useState } from "react";
import { Button } from "../../../shared/ui/button";
import { ConfirmDialog } from "../../../shared/ui/dialog";
import { Notice } from "../../../shared/ui/notice";
import { restoreMessage } from "../model/messages";
import { useLibraryAction } from "../model/useLibrary";

type Props = {
  trackId: string;
  blocked: boolean;
  /** A switched-on module offers this itself, so the Library only says the track is off air. */
  elsewhere: boolean;
  onDone: () => void;
};

/** What "Edit track" says about a track that is off the air, and the way back when no module offers one. */
export function OffAir({ trackId, blocked, elsewhere, onDone }: Props) {
  const action = useLibraryAction();
  const [asking, setAsking] = useState(false);
  if (action.outcome?.kind === "ok") return <Notice tone="synced">Back on the air.</Notice>;
  if (!blocked) return null;
  const putBack = () => {
    setAsking(false);
    void action.run("/api/admin/library/restore", { id: trackId }).then((result) => (result?.kind === "ok" ? onDone() : undefined));
  };
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-caption font-semibold break-anywhere text-warn">{elsewhere ? "Off the air. The Legal module puts it back." : "Off the air. Listeners do not hear it."}</p>
      {elsewhere ? null : (
        <>
          {action.outcome === null ? null : <Notice tone="error">{restoreMessage(action.outcome)}</Notice>}
          <Button className="self-start" disabled={action.pending} focusableWhenDisabled onClick={() => setAsking(true)}>
            {action.pending ? "Putting it back" : "Put back on the air"}
          </Button>
          <ConfirmDialog
            open={asking}
            onOpenChange={setAsking}
            title="Put this track back on the air?"
            description="It can be played to listeners again."
            confirmLabel="Put back on the air"
            cancelLabel="Keep it off"
            tone="primary"
            onConfirm={putBack}
          />
        </>
      )}
    </div>
  );
}

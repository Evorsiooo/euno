/** The Library with its Add tracks flow: the button, the progress panel and file drops share one upload queue, and added tracks refresh the table. */
import { useRef } from "react";
import { useSession } from "../../features/account/model/sessionStore";
import { TrashScreen } from "../../features/library/ui/trash-screen";
import { Button } from "../../shared/ui/button";
import { LibraryScreen, type LibraryScreenProps } from "../../features/library/ui/library-screen";
import { ModuleSlot, useModuleCan } from "../module-slot";
import { useUploadQueue } from "../../features/library-upload/model/useUploadQueue";
import { AddTracksButton, DropArea, UploadPanel } from "../../features/library-upload/ui/upload-panel";

export function LibraryPage({ search, onNavigate }: Pick<LibraryScreenProps, "search" | "onNavigate">) {
  const session = useSession();
  // Deleting for good and putting a taken-down song back are an admin's; a Music manager sees neither.
  const admin = session.status === "signed-in" && session.role === "admin";
  if (new URLSearchParams(search).get("view") === "trash") return <TrashScreen mayDelete={admin} onBack={() => onNavigate("/admin/library")} />;
  return <Songs admin={admin} search={search} onNavigate={onNavigate} />;
}

function Songs({ admin, search, onNavigate }: Pick<LibraryScreenProps, "search" | "onNavigate"> & { admin: boolean }) {
  const reload = useRef<(() => void) | null>(null);
  const queue = useUploadQueue(() => reload.current?.());
  const offAirElsewhere = useModuleCan("library.off_air");
  return (
    <DropArea onChoose={queue.add}>
      <LibraryScreen
        search={search}
        onNavigate={onNavigate}
        reloadRef={reload}
        trackExtra={(trackId) => <ModuleSlot id="library.track" trackId={trackId} />}
        putBack={offAirElsewhere ? "module" : admin ? "here" : "admin"}
        addTracks={
          <>
            <Button variant="quiet" onClick={() => onNavigate("/admin/library?view=trash")}>
              Trash
            </Button>
            <AddTracksButton onChoose={queue.add} />
          </>
        }
        uploading={queue.busy}
        uploads={<UploadPanel rows={queue.rows} reports={queue.reports} importing={queue.importing} onRetry={queue.retry} onRetryAll={queue.retryAll} onCancel={queue.cancel} onClear={queue.clear} />}
      />
    </DropArea>
  );
}

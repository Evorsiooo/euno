/** The Library with its Add tracks flow: the button, the progress panel and file drops share one upload queue, and added tracks refresh the table. */
import { useRef } from "react";
import { LibraryScreen, type LibraryScreenProps } from "../../features/library/ui/library-screen";
import { ModuleSlot, useModuleCan } from "../module-slot";
import { useUploadQueue } from "../../features/library-upload/model/useUploadQueue";
import { AddTracksButton, DropArea, UploadPanel } from "../../features/library-upload/ui/upload-panel";

export function LibraryPage({ search, onNavigate }: Pick<LibraryScreenProps, "search" | "onNavigate">) {
  const reload = useRef<(() => void) | null>(null);
  const queue = useUploadQueue(() => reload.current?.());
  const putBackElsewhere = useModuleCan("library.off_air");
  return (
    <DropArea onChoose={queue.add}>
      <LibraryScreen
        search={search}
        onNavigate={onNavigate}
        reloadRef={reload}
        trackExtra={(trackId) => <ModuleSlot id="library.track" trackId={trackId} />}
        putBackElsewhere={putBackElsewhere}
        addTracks={<AddTracksButton onChoose={queue.add} />}
        uploading={queue.busy}
        uploads={<UploadPanel rows={queue.rows} reports={queue.reports} importing={queue.importing} onRetry={queue.retry} onRetryAll={queue.retryAll} onCancel={queue.cancel} onClear={queue.clear} />}
      />
    </DropArea>
  );
}

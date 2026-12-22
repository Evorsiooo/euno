/** The Library with its Add tracks flow: the button, the progress panel and file drops share one upload queue, and added tracks refresh the table. */
import { useRef } from "react";
import { LibraryScreen } from "../../features/library/ui/library-screen";
import { useUploadQueue } from "../../features/library-upload/model/useUploadQueue";
import { AddTracksButton, DropArea, UploadPanel } from "../../features/library-upload/ui/upload-panel";

export function LibraryPage() {
  const reload = useRef<(() => void) | null>(null);
  const queue = useUploadQueue(() => reload.current?.());
  return (
    <DropArea onChoose={queue.add}>
      <LibraryScreen
        reloadRef={reload}
        addTracks={<AddTracksButton onChoose={queue.add} />}
        uploads={<UploadPanel rows={queue.rows} reports={queue.reports} onRetry={queue.retry} onRetryAll={queue.retryAll} onCancel={queue.cancel} onClear={queue.clear} />}
      />
    </DropArea>
  );
}

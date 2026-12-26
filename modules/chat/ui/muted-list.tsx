import { dateTimeText } from "../../../app/shared/ui/time";
import { useEffect, useState } from "react";
import { Button } from "../../../app/shared/ui/button";
import { LoadingRows } from "../../../app/shared/ui/loading";
import { Notice } from "../../../app/shared/ui/notice";
import { EmptyState, ErrorState } from "../../../app/shared/ui/states";
import { readMuted, staffRequest, type Muted } from "../model/api";

/** Who is muted in the chat, with Unmute (Admin, Listeners). */
export function MutedList() {
  const [list, setList] = useState<readonly Muted[] | "loading" | "error">("loading");
  const [round, setRound] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void readMuted(controller.signal)
      .then((muted) => setList(muted ?? "error"))
      .catch(() => undefined);
    return () => controller.abort();
  }, [round]);
  const reload = () => setRound((n) => n + 1);
  if (list === "loading") return <LoadingRows label="Loading muted listeners" rows={1} />;
  if (list === "error") {
    return (
      <ErrorState compact title="Could not load this list" action={<Button onClick={reload}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  if (list.length === 0) return <EmptyState compact title="Nobody is muted">DJs can mute a listener from the chat in the Studio.</EmptyState>;
  const unmute = (id: string) =>
    void staffRequest("unmute", { id }).then((result) => {
      setFailed(result.sent !== "sent");
      reload();
    });
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {failed ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      <ul className="flex min-w-0 flex-col">
        {list.map((person) => (
          <li key={person.id} className="flex min-w-0 items-center gap-3 border-b border-line py-2">
            <span className="min-w-0 flex-1 break-anywhere">
              <span className="font-semibold">{person.name}</span>
              <span className="block text-caption text-fg-muted">Muted {dateTimeText(person.atUtcMs)}</span>
            </span>
            <Button aria-label={`Unmute ${person.name}`} onClick={() => unmute(person.id)}>
              Unmute
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

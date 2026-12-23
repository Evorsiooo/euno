import { useEffect, useState } from "react";
import { Button } from "../../../app/shared/ui/button";
import { Skeleton } from "../../../app/shared/ui/loading";
import { Notice } from "../../../app/shared/ui/notice";
import { StatusBadge } from "../../../app/shared/ui/status-badge";
import { ErrorState } from "../../../app/shared/ui/states";
import { Switch } from "../../../app/shared/ui/toggle";
import { deskRequest, readDesk, type Desk, type DeskCaller } from "../model/api";

/** The queue, asked again every few seconds. `again` reads at once, after the DJ's own press. */
function useDesk(): { readonly desk: Desk | "loading" | "error"; readonly again: () => void } {
  const [desk, setDesk] = useState<Desk | "loading" | "error">("loading");
  const [round, setRound] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let seconds: number | null = null;
    const look = async () => {
      const found = await readDesk(controller.signal);
      if (controller.signal.aborted) return;
      if (found !== null) seconds = found.seconds;
      setDesk((now) => found ?? (typeof now === "string" ? "error" : now));
      if (seconds !== null) timer = setTimeout(() => void look(), seconds * 1_000);
    };
    void look();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [round]);
  return { desk, again: () => setRound((n) => n + 1) };
}

type Act = (action: "take" | "air" | "mute" | "end", body: unknown) => void;

function Row({ caller, act }: { caller: DeskCaller; act: Act }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2 last:border-b-0">
      <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-center gap-2">
        <span className="font-semibold break-anywhere">{caller.name}</span>
        {caller.status === "air" ? <StatusBadge signal="on-air">On air</StatusBadge> : null}
        {caller.muted ? <StatusBadge signal="warn">Muted</StatusBadge> : null}
      </span>
      {/* One group, so the two buttons move to the next line together. */}
      <span className="flex gap-2">
        {caller.status === "waiting" ? (
          <Button aria-label={`Put ${caller.name} on air`} onClick={() => act("air", { id: caller.id })}>
            Put on air
          </Button>
        ) : (
          <Button aria-label={`${caller.muted ? "Unmute" : "Mute"} ${caller.name}`} onClick={() => act("mute", { id: caller.id, muted: !caller.muted })}>
            {caller.muted ? "Unmute" : "Mute"}
          </Button>
        )}
        <Button variant="end" aria-label={`End the call with ${caller.name}`} onClick={() => act("end", { id: caller.id })}>
          End call
        </Button>
      </span>
    </li>
  );
}

/** The calls on the Studio's Live page: the "Take calls" switch and the queue. */
export function CallDesk() {
  const { desk, again } = useDesk();
  const [failed, setFailed] = useState(false);
  if (desk === "loading") return <Skeleton className="h-touch w-full" />;
  if (desk === "error") {
    return (
      <ErrorState title="Could not load the calls" action={<Button onClick={again}>Try again</Button>}>
        Check your connection and try again.
      </ErrorState>
    );
  }
  const act: Act = (action, body) =>
    void deskRequest(action, body).then((done) => {
      setFailed(!done);
      again();
    });
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Switch label="Take calls" checked={desk.open} disabled={!desk.live && !desk.open} onCheckedChange={(open) => act("take", { open })} />
      {desk.live ? null : <p className="text-fg-muted">Go live with your microphone to take calls.</p>}
      {failed ? <Notice tone="error">That did not work. Try again.</Notice> : null}
      {desk.callers.length === 0 ? (
        desk.open ? <p className="rounded-surface border border-line bg-surface p-4 text-fg-muted">No one is waiting.</p> : null
      ) : (
        <ul className="flex min-w-0 flex-col rounded-surface border border-line bg-surface">
          {desk.callers.map((caller) => (
            <Row key={caller.id} caller={caller} act={act} />
          ))}
        </ul>
      )}
    </div>
  );
}

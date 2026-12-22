import { useCallback, useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { Row, Rows } from "../../../shared/ui/group";
import { Skeleton } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { readReplays, type ReplaySummary } from "../model/replayData";
import { byLine, lengthText, titleOf } from "./words";

type Listed = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly replays: readonly ReplaySummary[]; readonly next: number | null };

function useReplayList() {
  const [state, setState] = useState<Listed>({ status: "loading" });
  const [older, setOlder] = useState<"idle" | "busy" | "failed">("idle");
  const load = useCallback(() => {
    setState({ status: "loading" });
    void readReplays(null).then((page) => setState(page === null ? { status: "error" } : { status: "ready", ...page }));
  }, []);
  useEffect(load, [load]);
  const more = () => {
    if (state.status !== "ready" || state.next === null || older === "busy") return;
    setOlder("busy");
    void readReplays(state.next).then((page) => {
      setOlder(page === null ? "failed" : "idle");
      if (page !== null) setState({ status: "ready", replays: [...state.replays, ...page.replays], next: page.next });
    });
  };
  return { state, older, reload: load, more };
}

function List({ list, onOpen }: { list: ReturnType<typeof useReplayList>; onOpen: (id: string) => void }) {
  const { state, older, reload, more } = list;
  if (state.status === "loading") {
    return (
      <div role="status" aria-label="Loading replays" className="flex min-w-0 flex-col gap-2">
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
        <Skeleton className="h-touch" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState title="Could not load replays" action={<Button onClick={reload}>Try again</Button>}>
        Try again.
      </ErrorState>
    );
  }
  if (state.replays.length === 0) return <EmptyState title="No replays yet.">Live shows appear here once they are published.</EmptyState>;
  return (
    <>
      <Rows>
        {state.replays.map((replay) => (
          <Row
            key={replay.id}
            title={
              <a href={`/replays?show=${replay.id}`} className="underline" onClick={(event) => { event.preventDefault(); onOpen(replay.id); }}>
                {titleOf(replay)}
              </a>
            }
            detail={byLine(replay)}
            end={lengthText(replay.durationMs)}
          />
        ))}
      </Rows>
      {older === "failed" ? <p role="alert">Could not load older shows. Try again.</p> : null}
      {state.next === null ? null : (
        <Button onClick={more} disabled={older === "busy"}>
          {older === "busy" ? "Loading" : "Show older"}
        </Button>
      )}
    </>
  );
}

/** The public "Replays" page (ux-spec 3.4): past shows, newest first. */
export function ReplayListPage({ onOpen }: { onOpen: (id: string) => void }) {
  const list = useReplayList();
  return (
    <>
      <TopBar title="Replays" />
      <div className="mx-auto flex w-full max-w-2xl min-w-0 flex-col gap-3 p-4 tablet:p-6">
        <List list={list} onOpen={onOpen} />
      </div>
    </>
  );
}

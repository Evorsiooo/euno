import { useCallback, useEffect, useState } from "react";
import { Button } from "../../../shared/ui/button";
import { PageHead, PublicColumn } from "../../../shared/ui/public-page";
import { StationArt } from "../../../shared/ui/station-art";
import { LoadingRows } from "../../../shared/ui/loading";
import { EmptyState, ErrorState } from "../../../shared/ui/states";
import { readReplays, type ReplaySummary } from "../model/replayData";
import { byLine, lengthText, titleOf } from "./words";
import { ShowMore } from "../../../shared/ui/show-more";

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

/** How many replays show before the visitor asks for more. */
const FIRST = 8;

function List({ list, onOpen }: { list: ReturnType<typeof useReplayList>; onOpen: (id: string) => void }) {
  const { state, older, reload, more } = list;
  const [shown, setShown] = useState(FIRST);
  if (state.status === "loading") {
    return (
      <LoadingRows label="Loading replays" />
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
      <ul className="grid min-w-0 gap-x-6 gap-y-3 tablet:grid-cols-3 tablet:gap-y-8 wide:grid-cols-4">
        {state.replays.slice(0, shown).map((replay) => (
          <li key={replay.id} className="relative flex min-w-0 items-center gap-3 rounded-surface bg-surface p-3 tablet:flex-col tablet:items-stretch">
            <StationArt seed={titleOf(replay)} className="w-20 shrink-0 rounded-surface tablet:w-full" />
            <span className="flex min-w-0 flex-1 flex-col">
              {/* The link's cover makes the whole card one target. */}
              <a href={`/replays?show=${replay.id}`} className="font-display text-title font-bold break-anywhere after:absolute after:inset-0 hover:underline" onClick={(event) => { event.preventDefault(); onOpen(replay.id); }}>
                {titleOf(replay)}
              </a>
              <span className="text-caption break-anywhere text-fg-muted">{byLine(replay)}</span>
              <span className="text-caption text-fg-muted tabular-nums">{lengthText(replay.durationMs)}</span>
            </span>
          </li>
        ))}
      </ul>
      {older === "failed" ? <ErrorState compact title="Could not load more">Try again in a moment.</ErrorState> : null}
      {state.next === null && shown >= state.replays.length ? null : (
        <ShowMore
          busy={older === "busy"}
          onClick={() => {
            if (shown >= state.replays.length) more();
            setShown(shown + FIRST);
          }}
          className="self-center"
        />
      )}
    </>
  );
}

/** The "Replays" part of the public page (ux-spec 3.4): past shows, newest first. */
export function ReplayListPage({ onOpen }: { onOpen: (id: string) => void }) {
  const list = useReplayList();
  return (
    <PublicColumn className="!gap-6">
      <PageHead title="Replays" />
      <List list={list} onOpen={onOpen} />
    </PublicColumn>
  );
}

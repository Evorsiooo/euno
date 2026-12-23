import type { ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { StatusBadge } from "../../../shared/ui/status-badge";
import type { NextShow, NowPlayingView } from "../model/embedModel";
import type { EmbedState } from "../model/useEmbed";

const MODE_LABEL = { live: "Live", auto_dj: "Auto-DJ", offline: "Offline" } as const;

/** The words under the badge: the track, or why there is none. Never shows server detail. */
function lines(view: NowPlayingView): { readonly title: string; readonly artist: string | null } {
  if (view.mode === "offline") return { title: "Not on air yet", artist: null };
  if (view.title === null) return { title: view.mode === "live" ? "Live now" : "Playing", artist: null };
  return { title: view.title, artist: view.artist };
}

/**
 * The player another website puts in an iframe (ux-spec 3.5): one compact row with the mode, the title and artist, the
 * Play control and an "Open station" link. It works from 320 px wide; long text wraps instead of widening the row.
 * `play` is the Play control of the player engine; the frame shows the row without it until the engine is mounted.
 */
export function EmbedPlayer({ state, next = null, onRetry, play, stationUrl = "/" }: { state: EmbedState; next?: NextShow | null; onRetry: () => void; play?: ReactNode; stationUrl?: string }) {
  return (
    <section aria-label="Radio player" className="flex min-w-0 flex-wrap items-center gap-3 rounded-surface border border-edge bg-surface p-3">
      <div className="min-w-0 flex-1 basis-48">
        {state.status === "loading" && (
          <div role="status" aria-label="Loading" className="flex flex-col gap-2">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-6 w-full" />
          </div>
        )}
        {state.status === "error" && (
          <div role="alert" className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 break-anywhere text-fg">Could not load the player.</span>
            <Button variant="secondary" onClick={onRetry}>Try again</Button>
          </div>
        )}
        {state.status === "ready" && <Ready view={state.view} />}
        {state.status === "ready" && next !== null ? <p className="min-w-0 pt-1 text-caption break-anywhere text-fg-muted">Next show: {next.title}, {startText(next.startUtcMs)}</p> : null}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {play}
        <a
          href={stationUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-touch min-w-touch items-center rounded-control px-2 text-body font-semibold text-fg underline underline-offset-2 hover:bg-control-hover"
        >
          Open station
        </a>
      </div>
    </section>
  );
}

/** The start in the visitor's own time, with the day when it is not today. */
function startText(startUtcMs: number): string {
  const start = new Date(startUtcMs);
  const today = start.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", ...(today ? {} : { weekday: "short" }) }).format(start);
}

function Ready({ view }: { view: NowPlayingView }) {
  const { title, artist } = lines(view);
  return (
    <div className="flex min-w-0 items-center gap-3">
      {view.coverUrl === null ? null : <img src={view.coverUrl} alt="" className="size-12 shrink-0 rounded-control object-cover" />}
      <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {view.mode === "live" ? <StatusBadge signal="on-air">Live</StatusBadge> : <span className="text-caption font-semibold text-fg-muted">{MODE_LABEL[view.mode]}</span>}
        {view.voiceLive && view.mode !== "live" && <span className="text-caption text-fg-muted">Voice live</span>}
      </div>
      <p className="min-w-0 text-title font-semibold break-anywhere text-fg">{title}</p>
      {artist !== null && <p className="min-w-0 break-anywhere text-fg-muted">{artist}</p>}
      </div>
    </div>
  );
}

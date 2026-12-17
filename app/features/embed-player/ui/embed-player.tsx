import type { ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { StatusBadge } from "../../../shared/ui/status-badge";
import type { NowPlayingView } from "../model/embedModel";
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
export function EmbedPlayer({ state, onRetry, play, stationUrl = "/" }: { state: EmbedState; onRetry: () => void; play?: ReactNode; stationUrl?: string }) {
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
      </div>
      <div className="flex min-w-0 shrink-0 items-center gap-3">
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

function Ready({ view }: { view: NowPlayingView }) {
  const { title, artist } = lines(view);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {view.mode === "live" ? <StatusBadge signal="on-air">Live</StatusBadge> : <span className="text-caption font-semibold text-fg-muted">{MODE_LABEL[view.mode]}</span>}
        {view.voiceLive && view.mode !== "live" && <span className="text-caption text-fg-muted">Voice live</span>}
      </div>
      <p className="min-w-0 text-title font-semibold break-anywhere text-fg">{title}</p>
      {artist !== null && <p className="min-w-0 break-anywhere text-fg-muted">{artist}</p>}
    </div>
  );
}

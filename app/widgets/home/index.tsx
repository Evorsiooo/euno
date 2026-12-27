/**
 * The public Home with the player's Play in its largest block. A widget, so the two features do not know each other.
 */
import type { ReactNode } from "react";
import { HomeScreen, type HomeParts } from "../../features/home/ui/home-screen";
import { requestNowPlaying, setCardInSight } from "../../features/player/model/barYield";
import { togglePlayback } from "../../features/player/model/controls";
import { useHeardTrack } from "../../features/player/model/heard";
import { setPagePreview, usePlayerAvailable, usePlayerChecking, usePlayerSnapshot } from "../../features/player/model/runtime";
import { showsPause } from "../../features/player/model/wording";
import { RoundPlay } from "../../shared/ui/public-page";
import { ModuleSlot } from "../module-slot";

function HeroPlay() {
  const { status, wantsPlay } = usePlayerSnapshot();
  const available = usePlayerAvailable();
  const checking = usePlayerChecking();
  const pause = showsPause(status, wantsPlay);
  return <RoundPlay pause={pause} data-playing={pause || undefined} disabled={(!available || checking) && !wantsPlay} focusableWhenDisabled onClick={() => togglePlayback(status, wantsPlay)} />;
}

/** Changes page without reloading it, so what is playing carries on. */
function ScheduleLink({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <a
      href="/schedule"
      className="-my-2.5 inline-flex min-h-touch items-center text-caption font-semibold break-anywhere text-fg-muted hover:text-fg"
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onNavigate("/schedule");
      }}
    >
      Full schedule
    </a>
  );
}

/** The bar names what the page read, so the two do not disagree before Play. */
function tellBar(track: { title: string | null; artist: string | null; coverUrl: string | null } | null): void {
  setPagePreview(track === null || track.title === null ? null : { title: track.title, artist: track.artist ?? "", album: "", coverUrl: track.coverUrl });
}

/** Tells the bar whether Home's own Play can be seen. */
function watchCard(card: HTMLElement | null) {
  if (card === null) return;
  setCardInSight(true);
  const observer = new IntersectionObserver(([entry]) => setCardInSight((entry?.intersectionRatio ?? 0) >= 0.9), { threshold: [0, 0.9, 1] });
  observer.observe(card);
  return () => {
    observer.disconnect();
    setCardInSight(false);
  };
}

export function Home({ onNavigate, design }: { onNavigate: (path: string) => void; design: (parts: HomeParts & { readonly modules: ReactNode }) => ReactNode }) {
  // The card names the track the bar names: the page's own read is up to half a minute behind it.
  const heard = useHeardTrack();
  return <HomeScreen heard={heard} onRead={tellBar} design={(parts) => design({ ...parts, modules: <ModuleSlot id="station.homeBlock" /> })} play={<HeroPlay />} cardRef={watchCard} onOpenPlayer={requestNowPlaying} scheduleLink={<ScheduleLink onNavigate={onNavigate} />} />;
}

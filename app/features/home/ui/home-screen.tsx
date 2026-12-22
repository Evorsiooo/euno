import type { ReactNode } from "react";
import type { HomeBlockId } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { Skeleton } from "../../../shared/ui/loading";
import { TopBar } from "../../../shared/ui/top-bar";
import { HOME_FALLBACK, homeFromAnswer, nowFromAnswer, type HomeSettings, type OnAirNow } from "../model/homeModel";
import { useVisibleRead, type Read } from "../model/useVisibleRead";
import { Links, LiveBanner, NowHero, Recent, UpNext } from "./blocks";

function useNowPlaying(settings: HomeSettings) {
  const { requestTimeoutSeconds } = useStation();
  return useVisibleRead<OnAirNow>({
    path: "/api/now-playing",
    parse: nowFromAnswer,
    isQuiet: (now) => now.offAir,
    // Doubled for each answer that finds nothing on air, so a page left open off air costs next to nothing.
    waitMs: (_, quiet) => Math.min(settings.refreshMs * 2 ** Math.max(0, quiet - 1), Math.max(settings.refreshMs, settings.offAirMaxMs)),
    timeoutSeconds: requestTimeoutSeconds,
  });
}

function Blocks({ settings, play }: { settings: HomeSettings; play: ReactNode }) {
  const { read, retry } = useNowPlaying(settings);
  const now: Read<OnAirNow> = read;
  const track = now.status === "ready" ? (now.value.title ?? "") : "";
  const offAir = now.status === "ready" && now.value.offAir;
  const block: Record<HomeBlockId, () => ReactNode> = {
    live: () => <LiveBanner key="live" />,
    nowPlaying: () => <NowHero key="nowPlaying" read={now} retry={retry} play={play} />,
    upNext: () => <UpNext key="upNext" />,
    recent: () => <Recent key="recent" track={track} firstRun={offAir} />,
    links: () => <Links key="links" links={settings.links} />,
  };
  return <>{settings.blocks.filter((entry) => entry.enabled).map((entry) => block[entry.id]())}</>;
}

/** The public Home (ux-spec 3.2): the blocks the station switched on, in its order. */
export function HomeScreen({ play }: { play: ReactNode }) {
  const { name, tagline, requestTimeoutSeconds } = useStation();
  // If the settings cannot be read, the blocks show in their starting order.
  const { read } = useVisibleRead({ path: "/api/station-settings", parse: homeFromAnswer, waitMs: () => null, timeoutSeconds: requestTimeoutSeconds });
  return (
    <>
      <TopBar title={name} />
      <div className="min-w-0 p-3 tablet:p-6">
        <div className="flex max-w-180 min-w-0 flex-col">
          {tagline === "" ? null : <p className="break-anywhere text-fg-muted">{tagline}</p>}
          {read.status === "loading" ? (
            <div role="status" aria-label="Loading home" className="flex flex-col gap-2 py-5">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-6 w-full" />
            </div>
          ) : (
            <Blocks settings={read.status === "ready" ? read.value : HOME_FALLBACK} play={play} />
          )}
        </div>
      </div>
    </>
  );
}

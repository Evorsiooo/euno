/**
 * The public site as one page: what is on air at the top, then the schedule, then the replays. `/schedule` and `/replays`
 * are the same page, scrolled to that part, so links to them keep working.
 */
import { useRef } from "react";
import { SchedulePage } from "../../features/schedule-public/ui/schedule-page";
import { ReplayListPage } from "../../features/replays/ui/replay-list-page";
import type { Addressed } from "../../shared/ui/address";
import { Home } from "../home";
import { PublicDesign } from "../module-slot/design";
import { useScrollToPart } from "./use-scroll-to-part";

export function PublicPage({ pathname, search, onNavigate }: Addressed & { pathname: string }) {
  const page = useRef<HTMLDivElement>(null);
  useScrollToPart(page, pathname === "/schedule" ? "schedule" : pathname === "/replays" ? "replays" : null);
  const schedule = (
    <div id="schedule" className="public-part border-t border-line">
      <SchedulePage search={search} onNavigate={onNavigate} />
    </div>
  );
  const replays = (
    <div id="replays" className="public-part">
      <ReplayListPage
        onOpen={(show) => {
          // Back from the replay then lands on the list, not at the top of the page.
          onNavigate("/replays", { replace: true, keepScroll: true });
          onNavigate(`/replays?show=${encodeURIComponent(show)}`);
        }}
      />
    </div>
  );
  return (
    <div ref={page} className="flex w-full min-w-0 flex-col">
      <Home
        onNavigate={(path) => onNavigate(path, { keepScroll: true })}
        design={(parts) => <PublicDesign search={search} parts={{ ...parts, schedule, replays }} />}
      />
    </div>
  );
}

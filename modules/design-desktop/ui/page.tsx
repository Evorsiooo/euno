import { useRef, type ReactNode, type RefObject } from "react";
import { Button } from "../../../app/shared/ui/button";
import type { ModuleSlotProps } from "../../clientTypes";
import "./design.css";

/** One window of the desktop: a title bar over its part. */
function Window({ title, children, className = "", at }: { title: string; children: ReactNode; className?: string; at?: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={at} className={`window flex min-w-0 flex-col ${className}`}>
      <div aria-hidden="true" className="title-bar flex items-center gap-2 px-2 py-1">
        <span className="size-3 shrink-0 border border-current" />
        <span className="stripes h-3 min-w-4 flex-1" />
        <span className="shrink-0 px-1">{title}</span>
        <span className="stripes h-3 min-w-4 flex-1" />
      </div>
      <div className="window-body min-w-0 p-3">{children}</div>
    </div>
  );
}

/** A retro computer: the station's parts each in a window on a pastel desktop, with a dock to jump between them. */
export function Page({ page }: ModuleSlotProps) {
  const player = useRef<HTMLDivElement>(null);
  const schedule = useRef<HTMLDivElement>(null);
  const replays = useRef<HTMLDivElement>(null);
  if (page === undefined) return null;
  const windows = (blocks: typeof page.after) =>
    blocks.length === 0 ? null : (
      <div className="flex w-full max-w-270 min-w-0 flex-wrap items-start justify-center gap-5">
        {blocks.map((block) => (
          <Window key={block.id} title={block.id === "upNext" ? "Calendar" : block.id === "recent" ? "History" : "Bookmarks"} className="min-w-0 flex-1 basis-80">
            {block.node}
          </Window>
        ))}
      </div>
    );
  const go = (at: RefObject<HTMLDivElement | null>) => () => at.current?.scrollIntoView({ block: "start" });
  return (
    <div className="design-desktop flex w-full min-w-0 flex-col items-center gap-5 px-3 pt-16 pb-3">
      <header className="flex w-full max-w-180 min-w-0 flex-col items-center gap-1 text-center">
        {page.logo === null ? (
          <p aria-hidden="true" className="wordmark max-w-full min-w-0 break-anywhere uppercase">
            {page.name}
          </p>
        ) : (
          <div className="window flex max-w-full p-2">{page.logo}</div>
        )}
        {page.tagline === "" ? null : <p className="min-w-0 break-anywhere">{page.tagline}</p>}
      </header>
      {page.live}
      {windows(page.before)}
      {page.player === null ? null : (
        <Window at={player} title="Player" className="w-full max-w-130">
          <section aria-label="Now playing" className="flex min-w-0 flex-col gap-3">
            <div className="screen min-w-0 p-2">{page.player.cover}</div>
            <div className="flex min-w-0 items-center gap-3">
              {page.player.play}
              <div className="min-w-0 flex-1">{page.player.line}</div>
            </div>
          </section>
        </Window>
      )}
      {windows(page.after)}
      <div className="home-modules w-full max-w-270 min-w-0">{page.modules}</div>
      <Window at={schedule} title="Schedule" className="w-full max-w-270">
        {page.schedule}
      </Window>
      <Window at={replays} title="Tapes" className="w-full max-w-270">
        {page.replays}
      </Window>
      <nav aria-label="Dock" className="dock window flex max-w-full min-w-0 flex-wrap justify-center gap-2 p-2">
        {page.player === null ? null : <Button onClick={go(player)}>Player</Button>}
        <Button onClick={go(schedule)}>Schedule</Button>
        <Button onClick={go(replays)}>Tapes</Button>
      </nav>
    </div>
  );
}

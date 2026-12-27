import { PublicColumn } from "../../../app/shared/ui/public-page";
import type { ModuleSlotProps } from "../../clientTypes";
import "./design.css";

/** Always black, one monospace face: the day runs down a single line with a glowing Play on it. */
export function Page({ page }: ModuleSlotProps) {
  if (page === undefined) return null;
  // The day's line starts at the player, so it serves when "Up next" comes straight after it, as it does to start with.
  const timed = page.player !== null && page.after[0]?.id === "upNext";
  const after = timed ? page.after.slice(1) : page.after;
  return (
    <div className="design-night flex w-full min-w-0 flex-col">
      <header className="night-head flex w-full min-w-0 flex-col items-start gap-1 px-4 py-3 pr-16">
        {page.logo === null ? (
          <p aria-hidden="true" className="min-w-0 font-bold break-anywhere uppercase">
            {page.name}
          </p>
        ) : (
          <div className="flex min-w-0">{page.logo}</div>
        )}
        {page.tagline === "" ? null : <p className="min-w-0 text-caption break-anywhere text-fg-muted">{page.tagline}</p>}
      </header>
      <PublicColumn className="!max-w-180 !gap-6">
        {page.live}
        {page.before.map((block) => block.node)}
        {timed ? (
          page.timeline
        ) : page.player === null ? null : (
          <section aria-label="Now playing" className="flex min-w-0 flex-wrap items-center gap-4">
            <div className="w-24 shrink-0">{page.player.cover}</div>
            <div className="min-w-0 flex-1 basis-32">{page.player.line}</div>
            {page.player.play}
          </section>
        )}
        {after.map((block) => block.node)}
        <div className="home-modules w-full min-w-0">{page.modules}</div>
      </PublicColumn>
      {page.schedule}
      {page.replays}
    </div>
  );
}

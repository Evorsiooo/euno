import { PublicColumn } from "../../../app/shared/ui/public-page";
import type { ModuleSlotProps, PublicParts } from "../../clientTypes";
import "./design.css";

/** A band that runs across the top with the station's own words. */
function Ticker({ page }: { page: PublicParts }) {
  const words = [page.name, page.tagline].filter((word) => word !== "").join("  /  ");
  return (
    <div aria-hidden="true" className="ticker w-full min-w-0 overflow-hidden bg-accent py-1 text-accent-fg">
      <div className="ticker-run flex w-max">
        {[0, 1].map((half) => (
          <span key={half} className="flex shrink-0">
            {[0, 1, 2, 3].map((copy) => (
              <span key={copy} className="px-4 whitespace-nowrap">
                {words}
              </span>
            ))}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The station's blocks in its order; "Up next" as large cards. */
function Blocks({ page, blocks }: { page: PublicParts; blocks: PublicParts["after"] }) {
  if (blocks.length === 0) return null;
  return (
    <PublicColumn className="!max-w-full !px-3 !py-4">
      <div className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-6">{blocks.map((block) => (block.id === "upNext" ? <div key={block.id} className="w-full min-w-0">{page.showCards}</div> : block.node))}</div>
    </PublicColumn>
  );
}

/** A listings wall: hard edges, condensed capitals, the picture as big as the page allows and labels laid over it. */
export function Page({ page }: ModuleSlotProps) {
  if (page === undefined) return null;
  return (
    <div className="design-listings flex w-full min-w-0 flex-col">
      <Ticker page={page} />
      <header className="masthead flex w-full min-w-0 items-end px-3 py-3 pr-16">
        {page.logo === null ? (
          <p aria-hidden="true" className="wordmark max-w-full min-w-0 break-anywhere">
            {page.name}
          </p>
        ) : (
          <div className="flex min-w-0">{page.logo}</div>
        )}
      </header>
      {page.live}
      <Blocks page={page} blocks={page.before} />
      {page.player === null ? null : (
        <section aria-label="Now playing" className="hero flex w-full min-w-0 flex-col tablet:flex-row">
          <div className="hero-art min-w-0 tablet:w-3/5">{page.player.cover}</div>
          <div className="flex min-w-0 flex-1 items-end gap-3 p-3 tablet:p-4">
            {page.player.play}
            <div className="min-w-0 flex-1">{page.player.line}</div>
          </div>
        </section>
      )}
      <Blocks page={page} blocks={page.after} />
      <div className="home-modules w-full min-w-0 px-3">{page.modules}</div>
      {page.replays}
      {page.schedule}
    </div>
  );
}

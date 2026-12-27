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

/** A listings wall: hard edges, condensed capitals, the picture as big as the page allows and labels laid over it. */
export function Page({ page }: ModuleSlotProps) {
  if (page === undefined) return null;
  const blocks = [...page.before, ...page.after];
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
      {page.player === null ? null : (
        <section aria-label="Now playing" className="hero flex w-full min-w-0 flex-col tablet:flex-row">
          <div className="hero-art min-w-0 tablet:w-3/5">{page.player.cover}</div>
          <div className="flex min-w-0 flex-1 items-end gap-3 p-3 tablet:p-4">
            {page.player.play}
            <div className="min-w-0 flex-1">{page.player.line}</div>
          </div>
        </section>
      )}
      {blocks.some((block) => block.id === "upNext") ? <PublicColumn className="!max-w-full !gap-0 !px-3 !py-4">{page.showCards}</PublicColumn> : null}
      {page.replays}
      <PublicColumn className="!max-w-full !px-3 !py-4">
        <div className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-6">
          {blocks.filter((block) => block.id !== "upNext").map((block) => block.node)}
          <div className="home-modules w-full min-w-0">{page.modules}</div>
        </div>
      </PublicColumn>
      {page.schedule}
    </div>
  );
}

import { useRef } from "react";
import { Button } from "../../../app/shared/ui/button";
import { PublicColumn } from "../../../app/shared/ui/public-page";
import type { ModuleSlotProps, PublicParts } from "../../clientTypes";

/** Who the station is: its logo or name, and its tagline. */
function Identity({ page }: { page: PublicParts }) {
  return (
    <>
      {page.logo === null ? (
        <p aria-hidden="true" className="max-w-full min-w-0 font-display text-heading font-bold break-anywhere uppercase tablet:text-stage">
          {page.name}
        </p>
      ) : (
        <div className="flex max-w-full min-w-0 rounded-surface bg-canvas px-4 py-2 text-left text-fg">{page.logo}</div>
      )}
      {page.tagline === "" ? null : <p className="stage-tagline max-w-190 min-w-0 font-display text-body font-semibold break-anywhere tablet:text-title">{page.tagline}</p>}
    </>
  );
}

function Column({ children }: { children: React.ReactNode }) {
  return (
    <PublicColumn>
      <div className="flex min-w-0 flex-wrap items-start gap-x-12 gap-y-10">{children}</div>
    </PublicColumn>
  );
}

/** What is on air and Play, centred on a field of the station's colour, under who the station is. */
function Stage({ page, onTop, onMore }: { page: PublicParts; onTop: boolean; onMore: () => void }) {
  return (
    <div className="stage flex w-full min-w-0 flex-col items-center gap-3 bg-accent px-4 pt-16 pb-4 text-center text-accent-fg tablet:gap-5 tablet:px-8 tablet:pb-6">
      {onTop ? <Identity page={page} /> : null}
      {page.live}
      <section aria-label="Now playing" className="flex w-full min-w-0 flex-1 flex-col items-center justify-center gap-3 tablet:gap-4">
        {page.player?.turntable}
        {page.player?.words}
      </section>
      <Button variant="quiet" onClick={onMore} className="!text-accent-fg">
        Scroll for more
      </Button>
    </div>
  );
}

export function Page({ page }: ModuleSlotProps) {
  const rest = useRef<HTMLDivElement>(null);
  if (page === undefined) return null;
  // With nothing before Now playing, the stage itself says who the station is.
  const onTop = page.player !== null && page.before.length === 0;
  return (
    <>
      {onTop ? null : (
        <div className="flex w-full min-w-0 flex-col items-center gap-3 bg-accent px-16 py-6 text-center text-accent-fg">
          <Identity page={page} />
        </div>
      )}
      {page.before.length === 0 ? null : <Column>{page.before.map((block) => block.node)}</Column>}
      {page.player === null ? null : <Stage page={page} onTop={onTop} onMore={() => rest.current?.scrollIntoView({ block: "start" })} />}
      <div ref={rest}>
        <Column>
          {page.player === null ? page.live : null}
          {page.after.map((block) => block.node)}
          <div className="home-modules w-full min-w-0">{page.modules}</div>
        </Column>
      </div>
      {page.schedule}
      <div className="bg-accent-soft">{page.replays}</div>
    </>
  );
}

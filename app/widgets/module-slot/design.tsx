/**
 * The public page laid out by the design the station picked under Appearance. A design is a module that fills
 * `public.design`; picking it is what turns it on. When it cannot be used, the parts stack plainly, so the station can
 * still be heard.
 */
import { Suspense, useEffect, type ReactNode } from "react";
import { CLIENT_MODULES } from "../../../modules/client";
import type { PublicParts } from "../../../modules/clientTypes";
import { designsIn } from "../../../modules/registry";
import { useStation } from "../../entities/station/station";
import { Skeleton } from "../../shared/ui/loading";
import { componentOf, Contain, modulesAllowed } from "./index";

const DESIGNS = designsIn(CLIENT_MODULES);

/** Every part in one column, in the station's order. */
function Plain({ page }: { page: PublicParts }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-6 px-4 pt-16 pb-4">
      <div className="flex min-w-0 flex-col items-center gap-3 text-center">
        {page.logo ?? <p className="max-w-full font-display text-heading font-bold break-anywhere uppercase">{page.name}</p>}
        {page.before.map((block) => block.node)}
        {page.live}
        {page.player?.words}
        {page.player?.play}
      </div>
      {page.after.map((block) => block.node)}
      {page.modules}
      {page.schedule}
      {page.replays}
    </div>
  );
}

function useChosenDesign(search: string) {
  const { design } = useStation();
  const wanted = new URLSearchParams(search).get("design") ?? design;
  return modulesAllowed ? (DESIGNS.find((entry) => entry.id === wanted) ?? DESIGNS[0]) : undefined;
}

/**
 * A screen of the public site that is not the one page (a replay), in the station's design: its style sheet and its root
 * class, without its layout.
 */
export function DesignLook({ search, children }: { search: string; children: ReactNode }) {
  const chosen = useChosenDesign(search);
  useEffect(() => {
    // The design's styles arrive with its component.
    if (chosen !== undefined) CLIENT_MODULES.find((module) => module.manifest.id === chosen.id)?.components[chosen.componentId]?.().catch(() => undefined);
  }, [chosen]);
  return <div className={`flex min-h-full w-full min-w-0 flex-col ${chosen?.id ?? ""}`}>{children}</div>;
}

/** `?design=` shows another design without saving it: the Appearance preview uses it. */
export function PublicDesign({ parts, search }: { parts: PublicParts; search: string }) {
  const chosen = useChosenDesign(search);
  const Design = chosen === undefined ? null : componentOf(CLIENT_MODULES, chosen.id, chosen.componentId);
  const plain = <Plain page={parts} />;
  if (Design === null) return plain;
  return (
    <Contain key={chosen?.id} fallback={plain}>
      <Suspense
        fallback={
          <div role="status" aria-label="Loading the page" className="w-full">
            <Skeleton className="h-96 w-full" />
          </div>
        }
      >
        <Design page={parts} />
      </Suspense>
    </Contain>
  );
}

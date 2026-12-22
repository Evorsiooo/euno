import { useCallback } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import { useDescribed } from "../model/useDescribed";
import { GroupForm } from "./group-form";
import { useUnsaved } from "./use-unsaved";

const KEY = "studioDefaults";

/** The Admin "Studio defaults" settings page (ux-spec 6.6): disconnect grace time, dead air and the pad count. */
export function StudioDefaultsScreen() {
  const { load, reload } = useDescribed();
  const { setDirty, question } = useUnsaved();
  const report = useCallback((dirty: boolean) => setDirty(KEY, dirty), [setDirty]);
  const group = load.status === "ready" ? load.value.find((candidate) => candidate.key === KEY) : undefined;
  return (
    <>
      <TopBar title="Studio defaults" />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <div role="status" aria-label="Loading studio defaults settings" className="flex max-w-180 flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : group === undefined ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          <GroupForm group={group} title="Studio defaults" onDirty={report} />
        )}
      </div>
      {question}
    </>
  );
}

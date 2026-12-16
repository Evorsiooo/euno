import type { ReactNode } from "react";
import { Button } from "../../../shared/ui/button";
import { Skeleton } from "../../../shared/ui/loading";
import { ErrorState } from "../../../shared/ui/states";
import { TopBar } from "../../../shared/ui/top-bar";
import type { GroupLoad } from "../model/useGroup";

/** The frame of a settings page that reads one group: the title, a skeleton while loading, a plain error with Try again, and the form. */
export function SettingsPage<T>({ title, load, reload, children }: { title: string; load: GroupLoad<T>; reload: () => void; children: (value: T) => ReactNode }) {
  return (
    <>
      <TopBar title={title} />
      <div className="min-w-0 p-4 tablet:p-6">
        {load.status === "loading" ? (
          <div role="status" aria-label={`Loading ${title.toLowerCase()} settings`} className="flex max-w-dialog flex-col gap-2">
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
            <Skeleton className="h-touch" />
          </div>
        ) : load.status === "error" ? (
          <ErrorState title="Could not load these settings" action={<Button onClick={reload}>Try again</Button>}>
            Check your connection and try again.
          </ErrorState>
        ) : (
          children(load.value)
        )}
      </div>
    </>
  );
}

import type { ReactNode } from "react";
import { Button } from "./button";
import { LoadingRows } from "./loading";
import { ErrorState } from "./states";
import { TopBar } from "./top-bar";

/** What a settings page is waiting on: loading, failed, or ready with the screen's own value. */
export type PageLoad<T> = { readonly status: "loading" } | { readonly status: "error" } | { readonly status: "ready"; readonly value: T };

/** The frame of a settings page that reads one group: the title, a skeleton while loading, a plain error with Try again, and the form. */
export function SettingsPage<T>({ title, load, reload, children }: { title: string; load: PageLoad<T>; reload: () => void; children: (value: T) => ReactNode }) {
  return (
    <>
      <TopBar title={title} />
      <div className="min-w-0 p-3 tablet:p-6">
        {load.status === "loading" ? (
          <LoadingRows label={`Loading ${title.toLowerCase()} settings`} className="max-w-180" />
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

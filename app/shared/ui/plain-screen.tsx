import type { ReactNode } from "react";
import { Heading } from "./heading";
import { Surface } from "./surface";

/** The layout of a screen outside the shells: the station name (which leads to Home) and no menu (ux-spec 3.6). */
export function PlainScreen({ stationName, title, children }: { stationName: string; title?: string; children: ReactNode }) {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-10 focus:rounded-control focus:border focus:border-line-strong focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold">
        Skip to content
      </a>
      <main id="main" tabIndex={-1} className="flex min-h-dvh min-w-0 items-start justify-center bg-canvas p-4 outline-none tablet:items-center">
        <div className="flex w-full max-w-dialog min-w-0 flex-col gap-4">
          <a href="/" className="inline-flex min-h-touch max-w-full min-w-0 items-center self-start font-display text-title font-semibold break-anywhere text-fg hover:underline">
            {stationName}
          </a>
          <Surface className="flex flex-col gap-4">
            {title === undefined ? null : (
              <Heading level={1} size="title">
                {title}
              </Heading>
            )}
            {children}
          </Surface>
        </div>
      </main>
    </>
  );
}

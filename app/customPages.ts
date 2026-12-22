import type { ComponentType } from "react";

/** What a file in `app/custom/pages/` exports (see CUSTOMIZING.md). */
export type CustomPageModule = { readonly default?: ComponentType; readonly title?: string };

export type CustomPage = { readonly title: string; readonly Page: ComponentType };

/** The pages of a station's own, by address: `custom/pages/about-us.tsx` is `/p/about-us`. A file without a page is left out. */
export function customPagesFrom(modules: Readonly<Record<string, CustomPageModule>>): ReadonlyMap<string, CustomPage> {
  return new Map(
    Object.entries(modules).flatMap(([file, module]) => {
      const name = /([a-z0-9-]+)\.tsx$/.exec(file)?.[1];
      const Page = module.default;
      return name === undefined || Page === undefined ? [] : [[`/p/${name}`, { title: module.title ?? name, Page }] as const];
    }),
  );
}

export const CUSTOM_PAGES = customPagesFrom(import.meta.glob<CustomPageModule>("./custom/pages/*.tsx", { eager: true }));

// A station's own styles load after the app's, so they win.
import.meta.glob("./custom/*.css", { eager: true });

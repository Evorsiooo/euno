import { useEffect } from "react";

/**
 * What a screen needs to keep its filters and open record in the address (ux-spec section 1), so Back and links work.
 * The app passes these in, as screens do not reach into the app's navigation themselves.
 */
export type Addressed = {
  readonly search: string;
  readonly onNavigate: (address: string, options?: { readonly keepScroll?: boolean; readonly force?: boolean; readonly replace?: boolean }) => void;
};

/** The screen's address with these values; an empty or missing one is left out. */
export function withQuery(path: string, values: Readonly<Record<string, string | null | undefined>>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== null && value !== undefined && value !== "") query.set(key, value);
  const text = query.toString();
  return text === "" ? path : `${path}?${text}`;
}

/**
 * A record named in the address may be on a later page of its list: `more` (null when there is no further page, or
 * one is already being fetched) is asked until the record turns up.
 */
export function useSeek(missing: boolean, more: (() => void) | null): void {
  const can = more !== null;
  useEffect(() => {
    if (missing) more?.();
    // `more` is a new function each render; what matters is whether it can be asked.
  }, [missing, can]);
}

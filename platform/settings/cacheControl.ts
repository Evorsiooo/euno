import type { ServerSettings } from "./groups";

/** The `Cache-Control` value for public read answers, from the `server` settings. */
export function publicCacheControl(server: ServerSettings): string {
  return `public, max-age=${server.publicCacheMaxAgeSeconds}, stale-while-revalidate=${server.publicCacheStaleSeconds}`;
}

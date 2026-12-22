import type { SettingsOf } from "./groups";

/** The `server` setting group: timeouts, caches and retry timings. */
export type ServerSettings = SettingsOf<"server">;

/** The `Cache-Control` value for public read answers, from the `server` settings. */
export function publicCacheControl(server: ServerSettings): string {
  return `public, max-age=${server.publicCacheMaxAgeSeconds}, stale-while-revalidate=${server.publicCacheStaleSeconds}`;
}

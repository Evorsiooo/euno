import type { Page, Route } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** A small in-test store that answers the playlist routes. */
export type Mode = "general" | "once_per_x_songs" | "once_per_x_minutes" | "sequential" | "fallback";
export type Item = { id: string; name: string; mode: Mode; interval: number | null; weight: number; jingleMode: boolean; enabled: boolean; tracks: string[]; hours?: unknown };
export type Song = { id: string; title: string; artist: string; durationMs: number; isJingle: boolean };

export const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
export const error = (route: Route, status: number, code: string) => json(route, status, { ok: false, error: { code, message: "x" } });
export const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
export const SONGS: Song[] = [1, 2, 3].map((n) => ({ id: uuid(n), title: `Song ${n}`, artist: `Artist ${n}`, durationMs: 180_000 + n * 1000, isJingle: false }));
export const LIMITS = { maxPlaylists: 200, maxNameLength: 100, maxOncePerSongs: 100, maxOncePerMinutes: 1440, maxWeight: 100, maxTracksPerChange: 50, maxTracksPerPlaylist: 5000, trackPageSize: 50, maxPlayWindows: 10 };

export type Mock = { items: Item[]; posts: { path: string; body: Record<string, unknown> }[]; fail?: { status: number; code: string }; failList?: boolean; next: number };

export const fresh = (items: Item[] = []): Mock => ({ items, posts: [], next: 100 });
export const item = (over: Partial<Item> = {}): Item => ({ id: uuid(50), name: "Morning mix", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true, tracks: [], ...over });

export function rowOf(p: Item) {
  const { tracks, ...rest } = p;
  return { ...rest, trackCount: tracks.length, createdAtUtcMs: 1 };
}

export function change(mock: Mock, path: string, body: Record<string, unknown>): Record<string, unknown> {
  const id = String(body.id);
  const target = mock.items.find((p) => p.id === id);
  if (path.endsWith("/save")) {
    const draft: Record<string, unknown> = { ...body };
    delete draft.id;
    if (target === undefined) {
      const made = { ...item(), ...draft, id: uuid(mock.next++), tracks: [] };
      mock.items.push(made);
      return { ok: true, id: made.id };
    }
    Object.assign(target, draft);
    return { ok: true, id };
  }
  if (path.endsWith("/delete")) mock.items = mock.items.filter((p) => p.id !== id);
  if (target === undefined) return { ok: true };
  const ids = (body.trackIds as string[] | undefined) ?? [];
  if (path.endsWith("/tracks/add")) {
    const fresher = ids.filter((t) => !target.tracks.includes(t));
    target.tracks.push(...fresher);
    return { ok: true, added: fresher.length };
  }
  if (path.endsWith("/tracks/remove")) target.tracks = target.tracks.filter((t) => !ids.includes(t));
  if (path.endsWith("/tracks/move")) {
    const at = target.tracks.indexOf(String(body.trackId));
    const to = body.direction === "up" ? at - 1 : at + 1;
    const other = target.tracks[to];
    if (other !== undefined) [target.tracks[at], target.tracks[to]] = [other, String(body.trackId)];
  }
  return { ok: true };
}

export async function mockRoutes(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/admin/library**", (route) => {
    const term = new URL(route.request().url()).searchParams.get("search")?.toLowerCase() ?? "";
    return json(route, 200, { ok: true, tracks: SONGS.filter((s) => s.title.toLowerCase().includes(term)), next: null });
  });
  await page.route("**/api/admin/playlists**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET") {
      if (mock.failList === true) return error(route, 503, "SERVICE_UNAVAILABLE");
      if (url.pathname.endsWith("/tracks")) {
        const target = mock.items.find((p) => p.id === url.searchParams.get("id"));
        const tracks = (target?.tracks ?? []).map((t, position) => ({ ...(SONGS.find((s) => s.id === t) as Song), album: "", position }));
        return json(route, 200, { ok: true, tracks, next: null });
      }
      return json(route, 200, { ok: true, playlists: [...mock.items].sort((a, b) => a.name.localeCompare(b.name)).map(rowOf), limits: LIMITS });
    }
    const body = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
    mock.posts.push({ path: url.pathname.replace("/api/admin/playlists", ""), body });
    if (mock.fail !== undefined) return error(route, mock.fail.status, mock.fail.code);
    return json(route, 200, change(mock, url.pathname, body));
  });
}

export async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockRoutes(page, mock);
  await openPage(page, "/admin/playlists", { width, height: 800 }, theme);
}
export const row = (page: Page, name: string) => page.getByRole("region", { name: "All playlists" }).getByRole("button", { name: new RegExp(`^${name}\\b`) });

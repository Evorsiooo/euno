import type { Page, Route } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** A small in-test Library that answers the library routes. */
export type Cues = { startMs: number | null; introMs: number | null; outroMs: number | null; endMs: number | null };
export type Track = { blocked?: boolean; id: string; title: string; artist: string; album: string; durationMs: number; cues: Cues; isJingle: boolean; allowLoopMix: boolean };

export const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
export const error = (route: Route, status: number, code: string) => json(route, status, { ok: false, error: { code, message: "x" } });
export const noCues: Cues = { startMs: null, introMs: null, outroMs: null, endMs: null };
export const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

export function tracks(): Track[] {
  return [
    { id: id(1), title: "Morning", artist: "Anna", album: "Day", durationMs: 185_000, cues: noCues, isJingle: false, allowLoopMix: false },
    { id: id(2), title: "Station ID", artist: "", album: "", durationMs: 6_000, cues: noCues, isJingle: true, allowLoopMix: false },
    { id: id(3), title: "Night", artist: "Bob", album: "Dark", durationMs: 3_725_000, cues: { ...noCues, introMs: 5_000 }, isJingle: false, allowLoopMix: true },
  ];
}

export type Mock = { list: Track[]; pageSize: number; gets: string[]; posts: { path: string; body: Record<string, unknown> }[]; fail?: { status: number; code: string }; slow?: number };

export function listPage(mock: Mock, query: URLSearchParams) {
  const search = (query.get("search") ?? "").toLowerCase();
  const jingle = query.get("jingle");
  const from = Number(query.get("after")?.split(".")[0] ?? "0");
  const rows = mock.list.filter((t) => (search === "" || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(search)) && (jingle === null || t.isJingle === (jingle === "yes")));
  const shown = rows.slice(from, from + mock.pageSize);
  const more = rows.length > from + mock.pageSize;
  return { ok: true, tracks: shown, next: more ? `${from + mock.pageSize}.${id(0)}` : null };
}

export async function mockLibrary(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/admin/library**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET") {
      mock.gets.push(url.search);
      if (mock.fail !== undefined) return error(route, mock.fail.status, mock.fail.code);
      return json(route, 200, listPage(mock, url.searchParams));
    }
    const body = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
    mock.posts.push({ path: url.pathname, body });
    if (mock.slow !== undefined) await new Promise((resolve) => setTimeout(resolve, mock.slow));
    if (mock.fail !== undefined) return error(route, mock.fail.status, mock.fail.code);
    if (url.pathname.endsWith("/delete")) mock.list = mock.list.filter((t) => !(body.ids as string[]).includes(t.id));
    else if (url.pathname.endsWith("/restore")) mock.list = mock.list.map((t) => (t.id === body.id ? { ...t, blocked: false } : t));
    else {
      const { id: trackId, ...edit } = body;
      mock.list = mock.list.map((t) => (t.id === trackId ? { ...t, ...(edit as Partial<Track>) } : t));
    }
    return json(route, 200, { ok: true });
  });
}

export async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockLibrary(page, mock);
  await openPage(page, "/admin/library", { width, height: 800 }, theme);
}
export const fresh = (over: Partial<Mock> = {}): Mock => ({ list: tracks(), pageSize: 50, gets: [], posts: [], ...over });
export const row = (page: Page, title: string) => page.getByRole("row", { name: new RegExp(`${title}`) });

import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Adding Library tracks to playlists, and the view the address holds. The routes are answered by a small in-test store. */

type Cues = { startMs: number | null; introMs: number | null; outroMs: number | null; endMs: number | null };
type Track = { id: string; title: string; artist: string; album: string; durationMs: number; cues: Cues; isJingle: boolean; allowLoopMix: boolean };

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const error = (route: Route, status: number, code: string) => json(route, status, { ok: false, error: { code, message: "x" } });
const noCues: Cues = { startMs: null, introMs: null, outroMs: null, endMs: null };
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

function tracks(): Track[] {
  return [
    { id: id(1), title: "Morning", artist: "Anna", album: "Day", durationMs: 185_000, cues: noCues, isJingle: false, allowLoopMix: false },
    { id: id(2), title: "Station ID", artist: "", album: "", durationMs: 6_000, cues: noCues, isJingle: true, allowLoopMix: false },
    { id: id(3), title: "Night", artist: "Bob", album: "Dark", durationMs: 3_725_000, cues: { ...noCues, introMs: 5_000 }, isJingle: false, allowLoopMix: true },
  ];
}

type Mock = { list: Track[]; pageSize: number; gets: string[]; posts: { path: string; body: Record<string, unknown> }[]; fail?: { status: number; code: string }; slow?: number };

function listPage(mock: Mock, query: URLSearchParams) {
  const search = (query.get("search") ?? "").toLowerCase();
  const jingle = query.get("jingle");
  const from = Number(query.get("after")?.split(".")[0] ?? "0");
  const rows = mock.list.filter((t) => (search === "" || `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(search)) && (jingle === null || t.isJingle === (jingle === "yes")));
  const shown = rows.slice(from, from + mock.pageSize);
  const more = rows.length > from + mock.pageSize;
  return { ok: true, tracks: shown, next: more ? `${from + mock.pageSize}.${id(0)}` : null };
}

async function mockLibrary(page: Page, mock: Mock): Promise<void> {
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
    else {
      const { id: trackId, ...edit } = body;
      mock.list = mock.list.map((t) => (t.id === trackId ? { ...t, ...(edit as Partial<Track>) } : t));
    }
    return json(route, 200, { ok: true });
  });
}

async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockLibrary(page, mock);
  await openPage(page, "/admin/library", { width, height: 800 }, theme);
}
const fresh = (over: Partial<Mock> = {}): Mock => ({ list: tracks(), pageSize: 50, gets: [], posts: [], ...over });

const playlistLimits = { maxPlaylists: 50, maxNameLength: 100, maxOncePerSongs: 100, maxOncePerMinutes: 1440, maxWeight: 100, maxTracksPerChange: 1, maxPlayWindows: 10 };

test.describe("playlists and the address", () => {
  test("adds the selected tracks to a playlist, a request's worth at a time", async ({ page }) => {
    const adds: unknown[] = [];
    await page.route("**/api/admin/playlists**", async (route) => {
      if (route.request().method() === "GET") return json(route, 200, { ok: true, playlists: [{ id: "p1", name: "Morning mix" }], limits: playlistLimits });
      adds.push(JSON.parse(route.request().postData() ?? "{}"));
      return json(route, 200, { ok: true, added: 1 });
    });
    await open(page, fresh());
    await page.getByRole("checkbox", { name: "Select Morning" }).click();
    await page.getByRole("checkbox", { name: "Select Night" }).click();
    await page.getByRole("button", { name: "Add to playlist" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Morning mix" }).click();
    await expect(page.getByText('Added 2 tracks to "Morning mix".')).toBeVisible();
    expect(adds).toEqual([
      { id: "p1", trackIds: [id(1)] },
      { id: "p1", trackIds: [id(3)] },
    ]);
  });

  test("an address with a search, a filter and a track opens that view, and Back returns to the one before", async ({ page }) => {
    const mock = fresh();
    await mockLibrary(page, mock);
    await openPage(page, `/admin/library?q=morn&jingle=no&track=${id(1)}`, { width: 1280, height: 800 }, "light");
    await expect(page.getByRole("searchbox", { name: "Search tracks" })).toHaveValue("morn");
    await expect(page.getByRole("tab", { name: "Not jingles" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("region", { name: "Edit track" }).getByLabel("Title")).toHaveValue("Morning");
    await page.getByRole("region", { name: "Edit track" }).getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL(/\?q=morn&jingle=no$/);
    await page.goBack();
    await expect(page.getByRole("region", { name: "Edit track" })).toBeVisible();
  });
});

test.describe("deleting the open track", () => {
  test("asks nothing about its unsaved typing, and Back does not reopen it", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("button", { name: "Edit Morning" }).click();
    await page.getByRole("region", { name: "Edit track" }).getByLabel("Title").fill("Not saved");
    await page.getByRole("checkbox", { name: "Select Morning" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete track" }).click();
    await expect(page.getByRole("region", { name: "Edit track" })).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/library$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/track=/);
    await expect(page.getByRole("region", { name: "Edit track" })).toHaveCount(0);
  });
});

import { expect, test, type Page, type Route } from "@playwright/test";
import { measureWidth, openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 4 step 2 part E2: the Playlists screen. The playlist routes are answered by a small in-test store. */

type Mode = "general" | "once_per_x_songs" | "once_per_x_minutes" | "sequential" | "fallback";
type Item = { id: string; name: string; mode: Mode; interval: number | null; weight: number; jingleMode: boolean; enabled: boolean; tracks: string[]; hours?: unknown };
type Song = { id: string; title: string; artist: string; durationMs: number; isJingle: boolean };

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const error = (route: Route, status: number, code: string) => json(route, status, { ok: false, error: { code, message: "x" } });
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const SONGS: Song[] = [1, 2, 3].map((n) => ({ id: uuid(n), title: `Song ${n}`, artist: `Artist ${n}`, durationMs: 180_000 + n * 1000, isJingle: false }));
const LIMITS = { maxPlaylists: 200, maxNameLength: 100, maxOncePerSongs: 100, maxOncePerMinutes: 1440, maxWeight: 100, maxTracksPerChange: 50, maxTracksPerPlaylist: 5000, trackPageSize: 50, maxPlayWindows: 10 };

type Mock = { items: Item[]; posts: { path: string; body: Record<string, unknown> }[]; fail?: { status: number; code: string }; failList?: boolean; next: number };

const fresh = (items: Item[] = []): Mock => ({ items, posts: [], next: 100 });
const item = (over: Partial<Item> = {}): Item => ({ id: uuid(50), name: "Morning mix", mode: "general", interval: null, weight: 1, jingleMode: false, enabled: true, tracks: [], ...over });

function rowOf(p: Item) {
  const { tracks, ...rest } = p;
  return { ...rest, trackCount: tracks.length, createdAtUtcMs: 1 };
}

function change(mock: Mock, path: string, body: Record<string, unknown>): Record<string, unknown> {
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

async function mockRoutes(page: Page, mock: Mock): Promise<void> {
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

async function open(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await mockRoutes(page, mock);
  await openPage(page, "/admin/playlists", { width, height: 800 }, theme);
}
const row = (page: Page, name: string) => page.getByRole("region", { name: "All playlists" }).getByRole("button", { name: new RegExp(`^${name}\\b`) });

test.describe("list", () => {
  test("first run says so and offers New playlist", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByText("No playlists yet")).toBeVisible();
    await expect(page.getByText("Make one to choose what plays between shows.")).toBeVisible();
  });

  test("shows the mode in words, the number of tracks, the status and a Fallback badge", async ({ page }) => {
    const mock = fresh([
      item({ name: "Alpha", mode: "once_per_x_songs", interval: 5, tracks: [uuid(1)] }),
      item({ id: uuid(51), name: "Beta", enabled: false }),
      item({ id: uuid(52), name: "Safety", mode: "fallback" }),
    ]);
    await open(page, mock);
    await expect(row(page, "Alpha")).toContainText("Once per 5 songs");
    await expect(row(page, "Alpha")).toContainText("1");
    await expect(row(page, "Beta")).toContainText("Off");
    await expect(row(page, "Safety")).toContainText("Fallback");
  });

  test("a failed load shows a plain error with Try again, which works", async ({ page }) => {
    const mock = fresh([item()]);
    mock.failList = true;
    await open(page, mock);
    await expect(page.getByRole("alert")).toContainText("Could not load playlists");
    mock.failList = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(row(page, "Morning mix")).toBeVisible();
  });
});

test.describe("editor", () => {
  test("shows the number only for the two once modes and the weight only for general rotation", async ({ page }) => {
    await open(page, fresh());
    await page.getByRole("button", { name: "New playlist" }).first().click();
    const mode = page.getByLabel("How it plays");
    await expect(page.getByLabel("Weight")).toBeVisible();
    await expect(page.getByLabel(/Play one every X/)).toHaveCount(0);
    await mode.selectOption("once_per_x_songs");
    await expect(page.getByLabel("Play one every X songs")).toBeVisible();
    await expect(page.getByLabel("Weight")).toHaveCount(0);
    await mode.selectOption("once_per_x_minutes");
    await expect(page.getByLabel("Play one every X minutes")).toBeVisible();
    await mode.selectOption("fallback");
    await expect(page.getByRole("switch", { name: "Playlist is on" })).toHaveCount(0);
    await mode.selectOption("sequential");
    await expect(page.getByRole("switch", { name: "Playlist is on" })).toBeVisible();
  });

  test("checks what was typed before sending anything", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("button", { name: "New playlist" }).first().click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Enter a name.")).toBeVisible();
    await page.getByLabel("Name").fill("Mix");
    await page.getByLabel("How it plays").selectOption("once_per_x_songs");
    await page.getByLabel("Play one every X songs").fill("1");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Enter a whole number from 2 to 100.")).toBeVisible();
    expect(mock.posts).toEqual([]);
  });

  test("saving a new playlist sends the form and opens its tracks section", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("button", { name: "New playlist" }).first().click();
    await page.getByLabel("Name").fill("  Night  ");
    await page.getByLabel("How it plays").selectOption("once_per_x_minutes");
    await page.getByLabel("Play one every X minutes").fill("30");
    await page.getByRole("switch", { name: "Do not show these tracks in Now playing or History" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: "Tracks (0)" })).toBeVisible();
    expect(mock.posts[0]).toEqual({ path: "/save", body: { name: "Night", mode: "once_per_x_minutes", interval: 30, weight: 1, jingleMode: true, enabled: true, hours: null } });
  });

  test("a second fallback gets its own plain sentence and keeps what was typed", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("button", { name: "New playlist" }).first().click();
    await page.getByLabel("Name").fill("Backup");
    await page.getByLabel("How it plays").selectOption("fallback");
    mock.fail = { status: 409, code: "CONFLICT" };
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alert")).toHaveText("Another playlist is already the fallback. Change that one first.");
    await expect(page.getByLabel("Name")).toHaveValue("Backup");
  });

  test("leaving with unsaved changes asks first", async ({ page }) => {
    await open(page, fresh([item()]), 375);
    await row(page, "Morning mix").click();
    await page.getByRole("button", { name: "Back to playlists" }).click();
    await expect(row(page, "Morning mix")).toBeVisible();
    await row(page, "Morning mix").click();
    await page.getByLabel("Name").fill("Changed");
    await page.getByRole("button", { name: "Back to playlists" }).click();
    await expect(page.getByText("Leave without saving?")).toBeVisible();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Name")).toHaveValue("Changed");
    await page.getByRole("button", { name: "Back to playlists" }).click();
    await page.getByRole("button", { name: "Leave without saving" }).click();
    await expect(row(page, "Morning mix")).toBeVisible();
  });

  test("on a wide screen the list stays, the first playlist shows, and picking another asks about unsaved changes", async ({ page }) => {
    await open(page, fresh([item(), item({ id: uuid(51), name: "Week nights" })]));
    await expect(page.getByLabel("Name")).toHaveValue("Morning mix");
    await page.getByLabel("Name").fill("Changed");
    await row(page, "Week nights").click();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Name")).toHaveValue("Changed");
    await row(page, "Week nights").click();
    await page.getByRole("button", { name: "Leave without saving" }).click();
    await expect(page.getByLabel("Name")).toHaveValue("Week nights");
  });

  test("renaming the playlist that opened by itself keeps it on screen and says Saved", async ({ page }) => {
    await open(page, fresh([item({ name: "Alpha" }), item({ id: uuid(51), name: "Evening" })]));
    await expect(page.getByLabel("Name")).toHaveValue("Alpha");
    await page.getByLabel("Name").fill("Zulu");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeInViewport();
    await expect(row(page, "Zulu")).toHaveAttribute("aria-current", "true");
    await expect(page.getByLabel("Name")).toHaveValue("Zulu");
  });

  for (const width of [320, 768, 1024, 1280]) {
    test(`a sequential playlist's track keeps its buttons on the title's line at ${width}px`, async ({ page }) => {
      await open(page, fresh([item({ mode: "sequential", tracks: [uuid(1), uuid(2)] })]), width);
      if (width < 1024) await row(page, "Morning mix").click();
      const track = page.getByRole("list", { name: "Tracks in this playlist" }).getByRole("listitem").first();
      await expect(track).toBeVisible();
      expect((await track.boundingBox())?.height).toBeLessThan(80);
    });
  }

  test("adding a track does not throw away unsaved details", async ({ page }) => {
    await open(page, fresh([item()]));
    await row(page, "Morning mix").click();
    await page.getByLabel("Name").fill("Typed but not saved");
    await page.getByLabel("Search the Library").fill("song 1");
    await page.getByRole("button", { name: "Add Song 1 by Artist 1" }).click();
    await expect(page.getByText('Added "Song 1".')).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tracks (1)" })).toBeVisible();
    await expect(page.getByLabel("Name")).toHaveValue("Typed but not saved");
  });

  test("delete names the playlist, keeps the tracks, and nothing is sent until confirmed", async ({ page }) => {
    const mock = fresh([item()]);
    await open(page, mock);
    await row(page, "Morning mix").click();
    await page.getByRole("button", { name: "Delete playlist" }).click();
    await expect(page.getByText('Delete "Morning mix"?')).toBeVisible();
    await expect(page.getByText("Tracks stay in the Library.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Keep playlist" })).toBeFocused();
    expect(mock.posts).toEqual([]);
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete playlist" }).click();
    await expect(page.getByText("No playlists yet")).toBeVisible();
    expect(mock.posts).toEqual([{ path: "/delete", body: { id: uuid(50) } }]);
  });
});

test.describe("when it plays", () => {
  test("choosing days, a time range and a date sends them, and a range without an end is refused first", async ({ page }) => {
    const mock = fresh([item({})]);
    await open(page, mock);
    await row(page, "Morning mix").click();
    await page.getByRole("switch", { name: "Only at certain times" }).click();
    for (const day of ["Saturday", "Sunday"]) await page.getByRole("checkbox", { name: day }).click();
    await page.getByRole("button", { name: "Add time range" }).click();
    await page.getByLabel("From").fill("08:00");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Give each time range a start and a different end.")).toBeVisible();
    expect(mock.posts).toEqual([]);
    await page.getByLabel("Until").fill("10:30");
    await page.getByLabel("First date (optional)").fill("2027-01-05");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    expect(mock.posts[0]?.body.hours).toEqual({ days: [1, 2, 3, 4, 5], windows: [{ fromMinute: 480, toMinute: 630 }], fromDate: "2027-01-05", toDate: null });
  });
});

test.describe("tracks", () => {
  test("Up and Down show only for a sequential playlist, and moving changes the order", async ({ page }) => {
    const mock = fresh([item({ mode: "sequential", tracks: [uuid(1), uuid(2), uuid(3)] })]);
    await open(page, mock);
    await row(page, "Morning mix").click();
    await expect(page.getByRole("button", { name: "Move Song 1 by Artist 1 up" })).toBeDisabled();
    await page.getByRole("button", { name: "Move Song 3 by Artist 3 up" }).click();
    await expect(page.getByRole("listitem").nth(1)).toContainText("Song 3");
    expect(mock.posts.at(-1)).toEqual({ path: "/tracks/move", body: { id: uuid(50), trackId: uuid(3), direction: "up" } });
  });

  test("a general playlist has no move buttons, and Remove says what was removed", async ({ page }) => {
    const mock = fresh([item({ tracks: [uuid(1), uuid(2)] })]);
    await open(page, mock);
    await row(page, "Morning mix").click();
    await expect(page.getByRole("button", { name: /Move Song/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Remove Song 1 by Artist 1" }).click();
    await expect(page.getByText('Removed "Song 1".')).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tracks (1)" })).toBeVisible();
  });

  test("adding a track already in the playlist says so", async ({ page }) => {
    await open(page, fresh([item({ tracks: [uuid(1)] })]));
    await page.getByLabel("Search the Library").fill("song 1");
    await page.getByRole("button", { name: "Add Song 1 by Artist 1" }).click();
    await expect(page.getByText('"Song 1" is already in this playlist.')).toBeVisible();
  });

  test("searching the Library narrows the list, and no match says so", async ({ page }) => {
    await open(page, fresh([item()]));
    const search = page.getByLabel("Search the Library");
    await search.fill("song 2");
    await expect(page.getByRole("list", { name: "Found tracks" }).getByRole("listitem")).toHaveCount(1);
    await search.fill("zzz");
    await expect(page.getByText("No tracks match.")).toBeVisible();
  });
});

test.describe("layout", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`list and editor fit at ${width}px in ${theme}`, async ({ page }) => {
        await open(page, fresh([item({ name: "A very long playlist name that has to wrap on a small screen", mode: "sequential", tracks: [uuid(1), uuid(2)] })]), width, theme);
        expect((await measureWidth(page)).overflowing).toEqual([]);
        await page.getByRole("button", { name: /^A very long playlist name/ }).click();
        await expect(page.getByRole("heading", { name: "Tracks (2)" })).toBeVisible();
        const sizes = await measureWidth(page);
        expect(sizes.scrollWidth).toBeLessThanOrEqual(sizes.windowWidth);
        expect(sizes.overflowing).toEqual([]);
      });
    }
  }
});

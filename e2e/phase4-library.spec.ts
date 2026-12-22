import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 4 step 2 part C: the Library screen. The Library routes are answered by a small in-test store. */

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
const row = (page: Page, title: string) => page.getByRole("row", { name: new RegExp(`${title}`) });

test.describe("list, search and filter", () => {
  test("shows tracks with length and jingle mark, in the order the server gives", async ({ page }) => {
    await open(page, fresh());
    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(4);
    await expect(row(page, "Morning")).toContainText("3:05");
    await expect(row(page, "Night")).toContainText("1:02:05");
    await expect(row(page, "Station ID")).toContainText("Jingle");
  });

  test("search runs on Enter and sends the text; the jingle filter sends its choice", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("searchbox", { name: "Search tracks" }).fill("night");
    expect(mock.gets.every((g) => g === "")).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("row")).toHaveCount(2);
    expect(mock.gets.at(-1)).toBe("?search=night");
    await page.getByRole("tab", { name: "Jingles", exact: true }).click();
    await expect(page.getByText("No tracks match.")).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByRole("row")).toHaveCount(4);
    await expect(page.getByRole("tab", { name: "All", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("searchbox", { name: "Search tracks" })).toHaveValue("");
  });

  test("an empty library says so and a failed load offers Try again", async ({ page }) => {
    const mock = fresh({ list: [] });
    await open(page, mock);
    await expect(page.getByText("Your library is empty.")).toBeVisible();
    mock.fail = { status: 503, code: "SERVICE_UNAVAILABLE" };
    await page.getByRole("tab", { name: "Jingles", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Could not load tracks");
    delete mock.fail;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("No tracks match.")).toBeVisible();
  });

  test("Show more adds the next page and then goes away", async ({ page }) => {
    await open(page, fresh({ pageSize: 2 }));
    await expect(page.getByRole("row")).toHaveCount(3);
    await page.getByRole("button", { name: "Show more" }).click();
    await expect(page.getByRole("row")).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  });
});

test.describe("edit", () => {
  const edit = async (page: Page, title: string) => {
    await row(page, title).getByRole("button", { name: `Edit ${title}` }).click();
    return page.getByRole("region", { name: "Edit track" });
  };

  test("saves tags, cue points in seconds and the two switches, and the table shows the new title", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await edit(page, "Morning");
    await dialog.getByLabel("Title").fill("Morning show");
    await dialog.getByLabel("Intro ends").fill("4.5");
    await dialog.getByLabel("End", { exact: true }).fill("180");
    await dialog.getByRole("switch", { name: "Jingle" }).click();
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Changes saved.");
    expect(mock.posts[0]).toEqual({
      path: "/api/admin/library/edit",
      body: { id: id(1), title: "Morning show", artist: "Anna", album: "Day", cues: { startMs: null, introMs: 4_500, outroMs: null, endMs: 180_000 }, isJingle: true, allowLoopMix: false },
    });
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(row(page, "Morning show")).toContainText("Jingle");
  });

  test("checks the title and the cue points before sending anything", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await edit(page, "Morning");
    await dialog.getByLabel("Title").fill("  ");
    await dialog.getByLabel("Outro starts").fill("500");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByText("Give the track a title.")).toBeVisible();
    await expect(dialog.getByText("A cue point is after the end of the track.")).toBeVisible();
    await dialog.getByLabel("Title").fill("Morning");
    await dialog.getByLabel("Outro starts").fill("100");
    await dialog.getByLabel("Intro ends").fill("120");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByText("Cue points must not go backwards.")).toBeVisible();
    expect(mock.posts).toEqual([]);
  });

  test("a refusal gets a plain sentence and keeps what was typed; a second press sends one request", async ({ page }) => {
    const mock = fresh({ slow: 400 });
    await open(page, mock);
    const dialog = await edit(page, "Night");
    await dialog.getByLabel("Artist").fill("Bobby");
    mock.fail = { status: 400, code: "INVALID_INPUT" };
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByRole("button", { name: "Saving changes" })).toBeDisabled();
    await page.keyboard.press("Enter");
    await expect(dialog.getByRole("alert")).toContainText("Check the title and the cue points.");
    await expect(dialog.getByLabel("Artist")).toHaveValue("Bobby");
    expect(mock.posts).toHaveLength(1);
  });

  test("a track that is already gone gets its own sentence", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    const dialog = await edit(page, "Night");
    mock.fail = { status: 404, code: "NOT_FOUND" };
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("This track no longer exists.");
  });
});

test.describe("delete", () => {
  test("select, ask first with the count, Keep tracks sends nothing, confirming deletes and clears the selection", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("checkbox", { name: "Select Morning" }).click();
    await page.getByRole("checkbox", { name: "Select Night" }).click();
    await expect(page.getByText("2 tracks selected")).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Delete 2 tracks?");
    await expect(dialog).toContainText("This cannot be undone.");
    await expect(dialog.getByRole("button", { name: "Keep tracks" })).toBeFocused();
    await dialog.getByRole("button", { name: "Keep tracks" }).click();
    expect(mock.posts).toEqual([]);
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete tracks" }).click();
    await expect(page.getByRole("row")).toHaveCount(2);
    await expect(page.getByText("tracks selected")).toHaveCount(0);
    await expect(page.getByRole("searchbox", { name: "Search tracks" })).toBeFocused();
    expect(mock.posts).toEqual([{ path: "/api/admin/library/delete", body: { ids: [id(1), id(3)] } }]);
  });

  test("select all picks every shown track, and a failed delete says so and keeps the selection", async ({ page }) => {
    const mock = fresh();
    await open(page, mock);
    await page.getByRole("checkbox", { name: "Select all shown tracks" }).click();
    await expect(page.getByText("3 tracks selected")).toBeVisible();
    mock.fail = { status: 503, code: "SERVICE_UNAVAILABLE" };
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete tracks" }).click();
    await expect(page.getByRole("alert")).toHaveText("Something went wrong. Try again in a moment.");
    await expect(page.getByText("3 tracks selected")).toBeVisible();
    await page.getByRole("button", { name: "Clear selection" }).click();
    await expect(page.getByText("tracks selected")).toHaveCount(0);
  });

  test("a new search drops selected tracks that are no longer shown", async ({ page }) => {
    await open(page, fresh());
    await page.getByRole("checkbox", { name: "Select Morning" }).click();
    await page.getByRole("searchbox", { name: "Search tracks" }).fill("night");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("row")).toHaveCount(2);
    await expect(page.getByText("1 track selected")).toHaveCount(0);
  });
});

test.describe("layout and keyboard", () => {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`fits at ${width}px in ${theme} with long tags; the edit panel fits; focus returns to Edit`, async ({ page }) => {
        const long = "a-very-long-track-title-with-no-spaces-at-all-to-stress-wrapping-0123456789";
        const mock = fresh({ list: [...tracks(), { id: id(9), title: long, artist: long, album: long, durationMs: 1_000, cues: noCues, isJingle: false, allowLoopMix: false }] });
        await open(page, mock, width, theme);
        const wide = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        expect(await wide()).toBe(false);
        const small = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("main button, main [role=tab], main input[type=search]")].filter((el) => el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 32).map((el) => el.textContent),
        );
        expect(small).toEqual([]);
        await page.getByRole("checkbox", { name: `Select ${long}` }).click();
        expect(await wide()).toBe(false);
        await page.getByRole("button", { name: `Edit ${long}` }).click();
        const panel = page.getByRole("region", { name: "Edit track" });
        await expect(panel).toBeVisible();
        expect(await wide()).toBe(false);
        const box = await panel.boundingBox();
        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
        await page.keyboard.press("Escape");
        await expect(panel.getByRole("button", { name: "Save changes" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: `Edit ${long}` })).toBeFocused();
      });
    }
  }

  test("another row asks before dropping typed changes", async ({ page }) => {
    await open(page, fresh(), 1280, "light");
    await page.getByRole("button", { name: "Edit Morning" }).click();
    const panel = page.getByRole("region", { name: "Edit track" });
    await panel.getByLabel("Title").fill("Morning, typed");
    await page.getByRole("button", { name: "Edit Night" }).click();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(panel.getByLabel("Title")).toHaveValue("Morning, typed");
    await page.getByRole("button", { name: "Edit Night" }).click();
    await page.getByRole("button", { name: "Leave without saving" }).click();
    await expect(panel.getByLabel("Title")).toHaveValue("Night");
  });

  test("the menu, Back and Close ask before dropping typed changes", async ({ page }) => {
    await open(page, fresh(), 1280, "light");
    const menu = page.getByRole("navigation", { name: "Main" }).first();
    const panel = page.getByRole("region", { name: "Edit track" });
    // One step of history inside the app, so that Back has somewhere to go.
    await menu.getByRole("link", { name: "Playlists" }).click();
    await menu.getByRole("link", { name: "Library" }).click();
    await page.getByRole("button", { name: "Edit Morning" }).click();
    await panel.getByLabel("Title").fill("Morning, typed");
    for (const leave of [() => menu.getByRole("link", { name: "Playlists" }).click(), () => page.goBack(), () => panel.getByRole("button", { name: "Close" }).click()]) {
      await leave();
      await page.getByRole("button", { name: "Keep editing" }).click();
      await expect(page).toHaveURL(/\/admin\/library\?track=/);
      await expect(panel.getByLabel("Title")).toHaveValue("Morning, typed");
    }
    await menu.getByRole("link", { name: "Playlists" }).click();
    await page.getByRole("button", { name: "Leave without saving" }).click();
    await expect(page).toHaveURL(/\/admin\/playlists$/);
  });

  test("the delete confirmation keeps Tab inside, Escape closes it and focus returns to Delete", async ({ page }) => {
    await open(page, fresh(), 375, "dark");
    await page.getByRole("checkbox", { name: "Select Morning" }).click();
    const trigger = page.getByRole("button", { name: "Delete", exact: true });
    await trigger.click();
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press("Tab");
      await expect
        .poll(() => page.evaluate(() => document.activeElement?.closest("[role=alertdialog]") !== null || document.activeElement?.hasAttribute("data-base-ui-focus-guard") === true))
        .toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});

test.describe("touch screen at tablet width", () => {
  test.use({ hasTouch: true });
  for (const width of [768, 820]) {
    test(`the filters and search are whole and controls keep touch sizes at ${width}px`, async ({ page }) => {
      await open(page, fresh(), width, "light");
      const search = await page.getByRole("searchbox", { name: "Search tracks" }).boundingBox();
      expect(search?.width ?? 0).toBeGreaterThanOrEqual(200);
      expect(search?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(await page.getByRole("tablist", { name: "Filter by jingle" }).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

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

import { expect, test, type Page, type Route } from "@playwright/test";
import { measureWidth, openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4: the Schedule screens, admin and public. The routes are answered by a small in-test store. */

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
/** Monday 21 December 2026, 10:00 in Paris. */
const NOW = Date.parse("2026-12-21T09:00:00Z");

type Show = Record<string, unknown> & { id: string; title: string };
const show = (over: Partial<Show> = {}): Show => ({
  id: uuid(1),
  title: "Morning Show",
  description: "Coffee and new music",
  djs: [{ id: uuid(2), username: "sam" }],
  startDate: "2026-12-21",
  startTime: "09:30",
  durationMinutes: 90,
  repeat: "weekly",
  untilDate: null,
  skipDates: [],
  playlistId: uuid(9),
  ...over,
});

type Mock = { shows: Show[]; posts: { path: string; body: Record<string, unknown> }[]; conflict?: boolean; fail?: boolean; failPost?: boolean };

async function mockAdmin(page: Page, mock: Mock): Promise<void> {
  await page.route("**/api/admin/users**", (route) => {
    const role = new URL(route.request().url()).searchParams.get("role");
    const users = role === "dj" ? [{ id: uuid(2), username: "sam", role, createdAtUtcMs: 1 }] : [{ id: uuid(3), username: "admin", role, createdAtUtcMs: 1 }];
    return json(route, 200, { ok: true, users, next: null });
  });
  await page.route("**/api/admin/playlists**", (route) => json(route, 200, { ok: true, playlists: [{ id: uuid(9), name: "Morning mix", totalDurationMs: 42 * 60_000 }] }));
  await page.route("**/api/admin/schedule**", (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      if (mock.fail === true) return json(route, 503, { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "x" } });
      return json(route, 200, { ok: true, timeZone: "Europe/Paris", shows: mock.shows });
    }
    const body = JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
    mock.posts.push({ path: new URL(request.url()).pathname.replace("/api/admin/schedule", ""), body });
    if (mock.failPost === true) return json(route, 503, { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "x" } });
    if (mock.conflict === true) {
      return json(route, 409, { ok: false, error: { code: "SCHEDULE_CONFLICT", message: "x" }, conflict: { showId: uuid(1), title: "Morning Show", startUtcMs: Date.parse("2026-12-28T08:30:00Z") } });
    }
    return json(route, 200, { ok: true, id: uuid(5) });
  });
}

async function expectFits(page: Page) {
  const size = await measureWidth(page);
  expect(size.overflowing).toEqual([]);
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth);
}

async function openAdmin(page: Page, mock: Mock, width = 1280, theme: "light" | "dark" = "light") {
  await page.clock.setFixedTime(NOW);
  await mockAdmin(page, mock);
  await openPage(page, "/admin/schedule", { width, height: 900 }, theme);
}

const publicShows = [
  { showId: uuid(1), title: "Morning Show", description: "Coffee and new music", hosts: ["sam"], startUtcMs: Date.parse("2026-12-21T08:30:00Z"), endUtcMs: Date.parse("2026-12-21T10:00:00Z") },
  { showId: uuid(4), title: "Late Session", description: "", hosts: [], startUtcMs: Date.parse("2026-12-23T19:00:00Z"), endUtcMs: Date.parse("2026-12-23T21:00:00Z") },
];

async function openPublic(page: Page, shows: unknown[] | null, width = 1280, theme: "light" | "dark" = "light") {
  await page.clock.setFixedTime(NOW);
  await page.route("**/api/schedule", (route) =>
    shows === null ? json(route, 503, { ok: false }) : json(route, 200, { ok: true, serverTimeUtcMs: NOW, timeZone: "Europe/Paris", fromUtcMs: NOW, toUtcMs: NOW + 8 * 86_400_000, shows }),
  );
  await openPage(page, "/schedule", { width, height: 900 }, theme);
}

test.describe("admin schedule", () => {
  test("first run says so, and a new show is saved", async ({ page }) => {
    const mock: Mock = { shows: [], posts: [] };
    await openAdmin(page, mock);
    await expect(page.getByText("No shows yet. Auto-DJ plays on its own until you add one.")).toBeVisible();
    await expect(page.getByText("No shows", { exact: false })).toHaveCount(1);
    await page.getByRole("button", { name: "New show", exact: true }).click();
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByText("Enter a title.")).toBeVisible();
    await page.getByLabel("Title").fill("Drive time");
    await page.getByRole("checkbox", { name: "sam" }).click();
    await page.getByLabel("Starts").fill("17:00");
    await page.getByLabel("Repeat").selectOption("weekly");
    await page.getByLabel("Date to skip").fill("2026-12-28");
    await page.getByRole("button", { name: "Add date" }).click();
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    expect(mock.posts[0]?.body).toEqual({ title: "Drive time", description: "", djIds: [uuid(2)], startDate: "2026-12-21", startTime: "17:00", durationMinutes: 60, repeat: "weekly", untilDate: null, skipDates: ["2026-12-28"], playlistId: null });
  });

  test("an overlap is named and the form stays", async ({ page }) => {
    const mock: Mock = { shows: [show()], posts: [], conflict: true };
    await openAdmin(page, mock);
    await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
    await page.getByLabel("Title").fill("Changed");
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByRole("alert")).toContainText("This overlaps 'Morning Show' on Monday 28 December");
    await expect(page.getByLabel("Title")).toHaveValue("Changed");
    expect(mock.posts[0]?.body).toMatchObject({ id: uuid(1), playlistId: uuid(9), startTime: "09:30" });
  });

  test("removing one airing of a repeating show sends its date", async ({ page }) => {
    const mock: Mock = { shows: [show()], posts: [] };
    await openAdmin(page, mock);
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
    await page.getByRole("button", { name: "Delete show" }).click();
    await page.getByRole("button", { name: "Only this one" }).click();
    await expect(page.getByText("Removed.")).toBeVisible();
    expect(mock.posts[0]).toEqual({ path: "/delete", body: { id: uuid(1), scope: "one", date: "2026-12-28" } });
    // Back on the week that was being looked at.
    await expect(page.getByText("28 Dec to 3 Jan")).toBeVisible();
  });

  test("a delete that fails says so on the form", async ({ page }) => {
    await openAdmin(page, { shows: [show()], posts: [], failPost: true });
    await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
    await page.getByRole("button", { name: "Delete show" }).click();
    await page.getByRole("button", { name: "Only this one" }).click();
    // The question has closed, and the panel says what happened.
    await expect(page.getByRole("button", { name: "Only this one" })).toBeHidden();
    await expect(page.getByRole("alert")).toContainText("Something went wrong");
  });

  test("the week is a timetable on a wide screen, and an empty hour starts a show then", async ({ page }) => {
    await openAdmin(page, { shows: [show()], posts: [] });
    const grid = page.getByRole("group", { name: "Week by hour" });
    await expect(grid.getByRole("group", { name: "Monday 21 December" }).getByRole("button", { name: /^Edit Morning Show/ })).toBeVisible();
    // The whole week fits a 900 px high window without scrolling.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
    await grid.getByRole("button", { name: "New show on Wednesday 23 December at 14:00" }).click();
    await expect(page.getByLabel("Starts")).toHaveValue("14:00");
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2026-12-23");
  });

  test("a show longer than its playlist is marked, quietly", async ({ page }) => {
    await openAdmin(page, { shows: [show()], posts: [] });
    await page.getByRole("button", { name: /^Edit Morning Show.*not filled with music$/ }).filter({ visible: true }).click();
    await expect(page.getByText("'Morning mix' has 42 min for a 90 min show")).toBeVisible();
    await page.getByLabel("Length in minutes").fill("40");
    await expect(page.getByText("Not filled with music:")).toBeHidden();
  });

  test("on a tablet the tools keep their words whole and short shows do not cover each other", async ({ page }) => {
    const shows = [0, 1, 2].map((n) => show({ id: uuid(30 + n), title: `Quarter ${n}`, startTime: `12:${n === 0 ? "00" : n * 15}`, durationMinutes: 15 }));
    await openAdmin(page, { shows, posts: [] }, 768);
    const today = await page.getByRole("button", { name: "Today", exact: true }).boundingBox();
    expect(today?.height).toBeLessThanOrEqual(48);
    const boxes = [];
    for (const n of [0, 1, 2]) boxes.push(await page.getByRole("button", { name: new RegExp(`^Edit Quarter ${n}`) }).boundingBox());
    expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y);
    expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(boxes[2]!.y);
    await expectFits(page);
  });

  test("a show ending just after midnight does not stretch the hours", async ({ page }) => {
    await openAdmin(page, { shows: [show({ startDate: "2026-12-22", startTime: "22:05" , durationMinutes: 120 })], posts: [] });
    // 24 tight hours, not a grid several screens tall.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
  });

  test("leaving with unsaved changes asks first", async ({ page }) => {
    await openAdmin(page, { shows: [show()], posts: [] });
    await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
    await page.getByLabel("Title").fill("Half typed");
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page.getByLabel("Title")).toHaveValue("Half typed");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Leave without saving" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("the show on air is marked, and Month and Day views work", async ({ page }) => {
    await openAdmin(page, { shows: [show()], posts: [] });
    await expect(page.getByRole("button", { name: /on now/ }).filter({ visible: true })).toBeVisible();
    await page.getByRole("tab", { name: "Month" }).click();
    await expect(page.getByRole("button", { name: /^Edit Morning Show/ })).toHaveCount(2);
    await page.getByRole("tab", { name: "Day" }).click();
    await expect(page.getByRole("button", { name: /^Edit Morning Show/ })).toHaveCount(1);
  });

  test("only an airing date can be skipped, and a failed second read is said", async ({ page }) => {
    const mock: Mock = { shows: [show()], posts: [] };
    await openAdmin(page, mock);
    await page.getByRole("button", { name: /Morning Show/ }).first().click();
    await page.getByLabel("Date to skip").fill("2026-12-22");
    await page.getByRole("button", { name: "Add date" }).click();
    await expect(page.getByText("The show does not air on that date.")).toBeVisible();
    await page.getByLabel("Date to skip").fill("2026-12-28");
    await page.getByRole("button", { name: "Add date" }).click();
    mock.fail = true;
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByText("The calendar below could not be updated.")).toBeVisible();
    mock.fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("The calendar below could not be updated.")).toHaveCount(0);
  });

  test("a phone month can add a show on an empty day", async ({ page }) => {
    await openAdmin(page, { shows: [show()], posts: [] }, 375);
    await page.getByRole("tab", { name: "Month" }).click();
    await page.getByRole("button", { name: "Add show on Thursday 24 December" }).click();
    await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2026-12-24");
  });

  test("a failed read offers Try again", async ({ page }) => {
    const mock: Mock = { shows: [], posts: [], fail: true };
    await openAdmin(page, mock);
    await expect(page.getByText("Could not load the schedule")).toBeVisible();
    mock.fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText("No shows yet")).toBeVisible();
  });
});

test.describe("public schedule", () => {
  test.use({ timezoneId: "Europe/Paris" });

  test("lists the week in the visitor's time zone and marks the show on now", async ({ page }) => {
    await openPublic(page, publicShows);
    await expect(page.getByText("Times in your time zone: Europe/Paris")).toBeVisible();
    await expect(page.getByText(/On now/).filter({ visible: true })).toBeVisible();
    // Wide screen: the lineup can be swapped for a timetable, where a block opens the show's words.
    await page.getByRole("button", { name: "Week grid" }).click();
    await expect(page).toHaveURL(/\/schedule\?view=week$/);
    await page.getByRole("button", { name: /^Morning Show, Monday 21 December, 09:30 to 11:00, on now$/ }).click();
    await expect(page.getByRole("dialog")).toContainText("Coffee and new music");
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: /^Late Session/ })).toBeVisible();
  });

  test("a phone lists the whole week grouped by day", async ({ page }) => {
    await openPublic(page, publicShows, 375);
    await expect(page.getByRole("region", { name: "Monday 21 December" }).getByText("Morning Show")).toBeVisible();
    await expect(page.getByRole("region", { name: "Wednesday 23 December" }).getByText("Late Session")).toBeVisible();
    await expect(page.getByRole("region", { name: "Tuesday 22 December" })).toContainText("No shows. Auto-DJ music plays.");
  });

  test("a show past midnight is on both days of the phone list", async ({ page }) => {
    const night = { showId: uuid(8), title: "Night Shift", description: "", hosts: [], startUtcMs: Date.parse("2026-12-22T22:00:00Z"), endUtcMs: Date.parse("2026-12-23T00:00:00Z") };
    await openPublic(page, [night], 375);
    for (const day of ["Tuesday 22 December", "Wednesday 23 December"]) {
      await expect(page.getByRole("region", { name: day }).getByText("Night Shift")).toBeVisible();
    }
  });

  test("the show on now keeps its words whole on the narrowest phone, and the day stays in sight", async ({ page }) => {
    const long = Array.from({ length: 6 }, (_, i) => ({ showId: uuid(40 + i), title: "Morning Show", description: "Coffee and new music", hosts: ["sam"], artworkUrl: "/cover.png", startUtcMs: Date.parse("2026-12-21T08:30:00Z") + i * 3_600_000, endUtcMs: Date.parse("2026-12-21T09:30:00Z") + i * 3_600_000 }));
    await openPublic(page, long, 320);
    const first = page.getByRole("region", { name: "Monday 21 December" });
    await expect(first.getByText("On now")).toBeVisible();
    // Two words at most on two lines, never a word broken in pieces.
    const title = (await first.getByText("Morning Show").first().boundingBox())!;
    expect(title.height).toBeLessThanOrEqual(52);
    expect(title.width).toBeGreaterThanOrEqual(90);
    await page.mouse.wheel(0, 300);
    await expect(first.getByRole("heading")).toBeInViewport();
    await expectFits(page);
  });

  test("says when nothing is scheduled, and when it cannot load", async ({ page }) => {
    await openPublic(page, []);
    await expect(page.getByText("No shows are scheduled.")).toBeVisible();
    await page.unroute("**/api/schedule");
    await openPublic(page, null);
    await expect(page.getByText("Could not load the schedule")).toBeVisible();
  });
});

test.describe("widths and themes", () => {
  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      test(`schedule screens fit at ${width} px, ${theme}`, async ({ page }) => {
        await openAdmin(page, { shows: [show()], posts: [] }, width, theme);
        await expect(page.getByRole("button", { name: /^Edit Morning Show/ })).toBeVisible();
        await expectFits(page);
        await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
        await expectFits(page);
        await openPublic(page, publicShows, width, theme);
        await expect(page.getByText("Morning Show").filter({ visible: true })).toBeVisible();
        await expectFits(page);
      });
    }
  }
});

test.describe("show artwork", () => {
  // A 1x1 png.
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

  async function mockPictures(page: Page, calls: string[]) {
    await page.route("**/api/station-settings", (route) => json(route, 200, { ok: true, settings: { images: { maxUploadBytes: 1_000_000, maxDimensionPx: 1024, qualityPercent: 85 } } }));
    await page.route("**/api/admin/images/**", (route) => {
      const step = new URL(route.request().url()).pathname.split("/").pop() ?? "";
      calls.push(step);
      return json(route, 200, step === "start" ? { ok: true, status: "upload", uploadId: uuid(70), uploadUrl: "https://media.test/put", contentType: "image/png" } : { ok: true, url: null });
    });
    await page.route("https://media.test/put", (route) => {
      calls.push("put");
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "PUT" } });
    });
  }

  test("a chosen picture is uploaded after the show is saved", async ({ page }) => {
    const calls: string[] = [];
    const mock: Mock = { shows: [show()], posts: [] };
    await openAdmin(page, mock);
    await mockPictures(page, calls);
    await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
    await page.getByLabel("Artwork (optional)", { exact: true }).setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
    expect(calls).toEqual(["start", "put", "attach"]);
  });

  test("a file that is not a picture leaves the show saved and says so", async ({ page }) => {
    const calls: string[] = [];
    await openAdmin(page, { shows: [show()], posts: [] });
    await mockPictures(page, calls);
    await page.getByRole("button", { name: /^Edit Morning Show/ }).click();
    await page.getByLabel("Artwork (optional)", { exact: true }).setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
    await page.getByRole("button", { name: "Save show" }).click();
    await expect(page.getByText("Saved, but that file cannot be used as a picture.")).toBeVisible();
    expect(calls).toEqual([]);
  });
});

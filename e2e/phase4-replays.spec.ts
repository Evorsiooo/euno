import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const show = (id: string, title: string, endedAtUtcMs: number | null) => ({ id, title, description: "", hostName: "sam", startedAtUtcMs: 1_700_000_000_000, endedAtUtcMs, published: false, allowJumping: true });

async function replays(page: Page, rows: unknown[], sent: unknown[], status = 200): Promise<void> {
  await page.route("**/api/**", (route) => json(route, 200, { ok: true, settings: {} }));
  await page.route("**/api/auth/session", (route) => json(route, 200, { ok: true, user: { username: "sam", role: "dj" } }));
  await page.route("**/api/studio/replays?**", (route) => json(route, status, { ok: status === 200, replays: rows, next: null }));
  await page.route("**/api/studio/replays/*", (route) => {
    sent.push(JSON.parse(route.request().postData() ?? "{}"));
    return json(route, 200, { ok: true });
  });
  await openPage(page, "/studio/replays", { width: 1280, height: 800 }, "light");
}

test("a DJ publishes, renames and deletes a replay; a running show has no actions", async ({ page }) => {
  const sent: unknown[] = [];
  await replays(page, [show("b", "On now", null), show("a", "Friday Night", 1_700_003_600_000)], sent);
  await expect(page.getByRole("button", { name: "Publish On now" })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish Friday Night" }).click();
  await expect(page.getByRole("button", { name: "Unpublish Friday Night" })).toBeVisible();
  await page.getByRole("button", { name: "Edit Friday Night" }).click();
  await page.getByLabel("Title").fill("Saturday");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Delete Saturday" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Saturday")).toHaveCount(0);
  expect(sent).toEqual([
    { channelId: "default", id: "a", published: true },
    { channelId: "default", id: "a", title: "Saturday", description: "", allowJumping: true },
    { channelId: "default", id: "a" },
  ]);
});

test("older replays: a failure keeps the list, and emptying the screen reads the first page again", async ({ page }) => {
  let older = 0;
  let firstPage = [show("a", "Friday Night", 1_700_003_600_000)];
  await replays(page, [], []);
  await page.route("**/api/studio/replays?**", (route) => {
    if (route.request().url().includes("before=")) {
      older += 1;
      return json(route, 503, { ok: false });
    }
    return json(route, 200, { ok: true, replays: firstPage, next: 1_700_000_000_000 });
  });
  await page.reload();
  await page.getByRole("button", { name: "Older replays" }).click();
  await expect(page.getByText("Could not load older replays.")).toBeVisible();
  await expect(page.getByText("Friday Night")).toBeVisible();
  expect(older).toBe(1);
  firstPage = [show("z", "Earlier", 1_700_003_600_000)];
  await page.getByRole("button", { name: "Delete Friday Night" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Earlier")).toBeVisible();
});

test("writes dates like every other screen, and asks before dropping typed changes", async ({ page }) => {
  await replays(page, [show("a", "Friday Night", 1_700_003_600_000)], []);
  await expect(page.getByText(/^\d{1,2} Nov 2023, \d{2}:\d{2} · 60 min/)).toBeVisible();
  const panel = page.getByRole("dialog", { name: "Edit replay" });
  await page.getByRole("button", { name: "Edit Friday Night" }).click();
  await panel.getByLabel("Title").fill("Saturday");
  await page.keyboard.press("Escape");
  // On a phone the sentence keeps a readable width, and the buttons go under it.
  await page.setViewportSize({ width: 375, height: 800 });
  expect((await panel.getByRole("alert").boundingBox())?.width).toBeGreaterThan(180);
  await panel.getByRole("button", { name: "Keep editing" }).click();
  await expect(panel.getByLabel("Title")).toHaveValue("Saturday");
  await panel.getByRole("button", { name: "Close" }).click();
  await panel.getByRole("button", { name: "Leave without saving" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit Friday Night" }).click();
  await expect(panel.getByLabel("Title")).toHaveValue("Friday Night");
});

test("says when there is nothing, and when the list cannot be read", async ({ page }) => {
  await replays(page, [], []);
  await expect(page.getByRole("heading", { name: "No replays yet." })).toBeVisible();
  await page.unrouteAll();
  await replays(page, [], [], 503);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

for (const [width, scheme] of [[320, "dark"], [1280, "light"]] as const) {
  test(`fits at ${width}px in ${scheme}`, async ({ page }) => {
    await replays(page, [show("a", "A very long show title that goes on and on until it has to wrap", 1_700_003_600_000)], []);
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme: scheme });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

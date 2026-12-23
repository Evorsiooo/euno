import { expect, test } from "@playwright/test";
import { fresh, json, onAir, open } from "./liveHelpers";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Failures the screen plan names that no screen's own spec covered. */

test("History says it could not load, and Try again works", async ({ page }) => {
  let failing = true;
  await page.route("**/api/admin/history*", (route) => (failing ? json(route, 503, { ok: false }) : json(route, 200, { ok: true, entries: [], next: null })));
  await openPage(page, "/admin/history", { width: 375 }, "light");
  await expect(page.getByText("Could not load history")).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Nothing has played yet")).toBeVisible();
});

test("the Live page says it could not go live", async ({ page }) => {
  await open(page, fresh());
  await page.route("**/api/studio/command", (route) => json(route, 500, { ok: false }));
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
  await expect(page.getByText("Could not go live. Try again.")).toBeVisible();
  await expect(onAir(page)).toHaveCount(0);
});

test("a replay whose sound cannot be read says so", async ({ page }) => {
  const show = {
    id: "r1", title: "Friday Night", hostName: "Sam", startedAtUtcMs: Date.UTC(2026, 11, 18, 20), durationMs: 40_000, description: "", allowJumping: true, voice: [],
    tracks: [{ atMs: 0, durationMs: 40_000, title: "Opening song", artist: "Band", isJingle: false, url: "/missing.wav" }],
  };
  await page.route("**/api/replays/show?**", (route) => json(route, 200, { ok: true, replay: show }));
  await page.route("**/missing.wav", (route) => route.fulfill({ status: 404, body: "" }));
  await openPage(page, "/replays?show=r1", { width: 1280, height: 800 }, "light");
  await page.getByRole("main").getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("main").getByText("This replay could not be played. Try again later.")).toBeVisible();
});

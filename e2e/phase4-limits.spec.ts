import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4: the Limits and usage settings page. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const row = (provider: string, metric: string, label: string, unit: string, window: string, used: number, state = "ok") => ({ source: { provider, metric, label, unit, window }, decision: { used, state } });
const usage = {
  ok: true,
  overview: {
    settings: { limitsEnabled: true, protectionEnabled: true, cacheSeconds: 60, flushIntervalSeconds: 60 },
    rows: [row("cloudflare-workers", "http.requests", "Worker requests", "requests", "day", 81_250, "soft"), row("cloudflare-d1", "db.rows_written", "Database rows written", "rows", "day", 1_204)],
  },
  limits: [{ scope: "site", provider: "cloudflare-workers", metric: "http.requests", softLimit: 80_000, hardLimit: 100_000, enabled: true }],
  defaults: { limitsEnabled: true, protectionEnabled: true, cacheSeconds: 30, flushIntervalSeconds: 10 },
  ranges: { cacheSeconds: { min: 0, max: 86_400 }, flushIntervalSeconds: { min: 1, max: 86_400 } },
  presets: [
    { id: "cloudflare-free", name: "Cloudflare free plan", provider: "cloudflare-workers", checkedOn: "2026-12-10", sourceUrl: "https://developers.cloudflare.com/workers/platform/limits/", inUse: true },
    { id: "daily-free", name: "Daily, free plan", provider: "daily", checkedOn: "2026-12-11", sourceUrl: "https://www.daily.co/pricing/webrtc-infrastructure", inUse: false },
  ],
  voiceProviders: ["cloudflare"],
};

async function mock(page: Page): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: [{ id: "primary", provider: "r2", enabled: true, usedBytes: 2_500_000_000, softCapBytes: 10_000_000_000 }] }));
  await page.route("**/api/admin/usage", (route) => {
    if (route.request().method() !== "PUT") return json(route, usage);
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  await page.route("**/api/admin/usage/preset", (route) => {
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true, applied: 1 });
  });
  return sent;
}

test("shows what is used and saves only the limits that changed", async ({ page }) => {
  const sent = await mock(page);
  await openPage(page, "/admin/settings/limits", { width: 1280 }, "light");
  await expect(page.getByText("81,250 requests used today, estimated by Euno.")).toBeVisible();
  await expect(page.getByText("Near the limit")).toBeVisible();
  await expect(page.getByText("2.5 GB used of 10 GB, estimated by Euno.")).toBeVisible();
  const rows = page.getByRole("group", { name: "Database rows written (Cloudflare D1)" });
  await rows.getByLabel("Stop at").fill("10");
  await rows.getByLabel("Warn at").fill("20");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(rows.getByText("The first number must not be higher than the stop number.")).toBeVisible();
  expect(sent).toEqual([]);
  await rows.getByLabel("Warn at").fill("5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual([{ settings: usage.overview.settings, upsertLimits: [{ scope: "site", provider: "cloudflare-d1", metric: "db.rows_written", softLimit: 5, hardLimit: 10, enabled: true }] }]);
});

test("names a timing's range on leaving the box, and resets how limits work", async ({ page }) => {
  const sent = await mock(page);
  await openPage(page, "/admin/settings/limits", { width: 1280 }, "light");
  const flush = page.getByLabel("Write counts every (seconds)");
  await flush.fill("0");
  await flush.press("Tab");
  await expect(page.getByText("Enter a number from 1 to 86400.")).toBeVisible();
  await page.getByRole("button", { name: "Reset how limits work to defaults" }).click();
  await expect(flush).toHaveValue("10");
  expect(sent).toEqual([]);
});

test("ticked plans are applied together, only after asking", async ({ page }) => {
  const sent = await mock(page);
  await openPage(page, "/admin/settings/limits", { width: 375 }, "dark");
  await expect(page.getByText("In use")).toHaveCount(1);
  await expect(page.getByText("Voice service not set up on this site.")).toBeVisible();
  const use = page.getByRole("button", { name: "Use these limits" });
  await expect(use).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("checkbox", { name: "Select all free plans" }).click();
  await use.click();
  expect(sent).toEqual([]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Use these limits" }).click();
  await expect.poll(() => sent).toEqual([{ presetIds: ["cloudflare-free", "daily-free"], versions: { "cloudflare-free": "", "daily-free": "" } }]);
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await mock(page);
      await openPage(page, "/admin/settings/limits", { width }, theme);
      await page.getByLabel("Check usage again after (seconds)").fill("61");
      await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test("stored bytes are a current total, and byte limits are typed in GB", async ({ page }) => {
  const sent: unknown[] = [];
  const rows = [row("primary", "storage.bytes", "Stored files: main storage", "bytes", "current", 2_500_000_000), row("cloudflare", "voice.egress_bytes", "Voice data", "bytes", "month", 450_000_000)];
  const limits = [{ scope: "site", provider: "primary", metric: "storage.bytes", softLimit: 8_000_000_000, hardLimit: null, enabled: true }];
  await mock(page);
  await page.route("**/api/admin/usage", (route) => {
    if (route.request().method() !== "PUT") return json(route, { ...usage, overview: { ...usage.overview, rows }, limits });
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  await openPage(page, "/admin/settings/limits", { width: 375 }, "light");
  const stored = page.getByRole("group", { name: "Stored files: main storage" });
  await expect(stored.getByText("2.5 GB stored now, estimated by Euno.")).toBeVisible();
  await expect(page.getByText("450 MB used this month, estimated by Euno.")).toBeVisible();
  await expect(stored.getByLabel("Warn at (GB)")).toHaveValue("8");
  await stored.getByLabel("Stop at (GB)").fill("-1");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(stored.getByText("Enter numbers, or leave a box empty for no limit.")).toBeVisible();
  expect(sent).toEqual([]);
  await stored.getByLabel("Stop at (GB)").fill("9.5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual([{ settings: usage.overview.settings, upsertLimits: [{ scope: "site", provider: "primary", metric: "storage.bytes", softLimit: 8_000_000_000, hardLimit: 9_500_000_000, enabled: true }] }]);
});

test("shows what a plan changed and takes or passes over it only when asked", async ({ page }) => {
  const sent = await mock(page);
  const changes = [{ label: "Voice minutes", unit: "minutes", window: "month", kind: "stop", from: 10_000, to: 8_000 }];
  await page.route("**/api/admin/usage", (route) => json(route, { ...usage, presets: [{ ...usage.presets[1], changes }] }));
  await page.route("**/api/admin/usage/preset/keep", (route) => {
    sent.push("keep");
    return json(route, { ok: true });
  });
  await openPage(page, "/admin/settings/limits", { width: 375 }, "light");
  await expect(page.getByText("Voice minutes a month: stop at 8,000 (was 10,000)")).toBeVisible();
  await page.getByRole("button", { name: "Use the new limits of Daily, free plan" }).click();
  expect(sent).toEqual([]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Use new limits" }).click();
  await expect.poll(() => sent).toEqual([{ presetIds: ["daily-free"], versions: { "daily-free": "" } }]);
  await page.getByRole("button", { name: "Keep my numbers for Daily, free plan" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Keep my numbers" }).click();
  await expect.poll(() => sent).toContain("keep");
});

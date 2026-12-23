import { expect, test, type Page } from "@playwright/test";
import { measureBoxes, measureTargets, measureWidth, openPage, signedIn, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 5: the listening figures on the Admin Listeners page. */

const REPORT = {
  ok: true,
  days: 7,
  peak: 52,
  peakAtUtcMs: Date.UTC(2026, 11, 18, 19, 40),
  hours: 1283.5,
  regions: [
    { area: "Europe", offsetHours: 1, hours: 803.2 },
    { area: "America", offsetHours: -5, hours: 311 },
    { area: "Asia", offsetHours: 9, hours: 148.4 },
    { area: "Other", offsetHours: 0, hours: 20.9 },
  ],
};

async function open(page: Page, width: number, theme: "light" | "dark", report: unknown = REPORT): Promise<string[]> {
  await signedIn(page);
  const asked: string[] = [];
  await page.route("**/api/station-settings", (route) => route.fulfill({ json: { ok: true, settings: { modules: { enabled: ["analytics"] } } } }));
  await page.route("**/api/modules/analytics/report*", (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.fulfill({ json: report });
  });
  await page.route("**/api/modules/analytics/now", (route) => route.fulfill({ json: { ok: true, now: 14, refreshSeconds: 60 } }));
  await openPage(page, "/admin/listeners", { width }, theme);
  return asked;
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`listening figures fit at ${width}px, ${theme}`, async ({ page }) => {
      await open(page, width, theme);
      await expect(page.getByText("Europe (UTC+1)")).toBeVisible();
      const size = await measureWidth(page);
      expect(size.overflowing).toEqual([]);
      expect(await measureBoxes(page)).toEqual([]);
      expect(await measureTargets(page)).toEqual([]);
    });
  }
}

test("another period is asked for when picked", async ({ page }) => {
  const asked = await open(page, 1280, "light");
  await expect(page.getByText("Listening now")).toBeVisible();
  await page.getByRole("tab", { name: "30 days" }).click();
  await expect.poll(() => asked.at(-1)).toBe("?days=30");
});

test("a station nobody listened to says so", async ({ page }) => {
  await open(page, 1280, "light", { ok: true, days: 7, peak: 0, peakAtUtcMs: null, hours: 0, regions: [] });
  await expect(page.getByText("No listening recorded yet.")).toBeVisible();
});

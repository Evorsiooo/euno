import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4: the History screen. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const at = (minute: number) => Date.UTC(2026, 2, 2, 8, minute);
const entries = [
  { startedAtUtcMs: at(8), title: "Night Drive Home Through The Long Valley", artist: "The Quiet Hours", isJingle: false, djName: null },
  { startedAtUtcMs: at(4), title: "Slow Morning", artist: "Mara Lind", isJingle: false, djName: "Sam" },
];

async function mock(page: Page, rows = entries): Promise<string[]> {
  const asked: string[] = [];
  await page.route("**/api/admin/history*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    if (query.has("to")) return json(route, { ok: true, entries: [], next: null });
    return json(route, { ok: true, entries: rows, next: rows.length > 0 ? at(4) : null });
  });
  return asked;
}

test("lists what played and asks for more and for jingles", async ({ page }) => {
  const asked = await mock(page);
  await openPage(page, "/admin/history", { width: 1280, height: 900 }, "light");
  await expect(page.getByRole("cell", { name: "Slow Morning" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Auto-DJ" })).toBeVisible();
  await page.getByRole("button", { name: "Show more" }).click();
  await expect.poll(() => asked.at(-1)).toBe(`to=${at(4)}`);
  await page.getByText("Show jingles").click();
  await expect.poll(() => asked.at(-1)).toBe("jingles=1");
});

test("says when nothing has played, and when the dates match nothing", async ({ page }) => {
  await mock(page, []);
  await openPage(page, "/admin/history", { width: 375 }, "dark");
  await expect(page.getByText("Nothing has played yet")).toBeVisible();
  await page.getByLabel("To", { exact: true }).fill("2026-01-01");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page.getByText("No plays in this range")).toBeVisible();
});

for (const width of [320, 1280]) {
  test(`the backwards-range message leaves the dates readable at ${width}px`, async ({ page }) => {
    await mock(page);
    await openPage(page, "/admin/history", { width }, "light");
    await page.getByLabel("To", { exact: true }).fill("2026-01-02");
    await page.getByLabel("From").fill("2026-01-03");
    await expect(page.getByText("Pick a day on or after the start.")).toBeVisible();
    for (const field of [page.getByLabel("From"), page.getByLabel("To", { exact: true })]) {
      const box = await field.boundingBox();
      expect(box?.y).toBeGreaterThanOrEqual(0);
      expect(box?.width).toBeGreaterThanOrEqual(130);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await mock(page);
      await openPage(page, "/admin/history", { width }, theme);
      await expect(page.getByRole("table")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

test("the dates and the jingles switch are in the address, so a link and Back bring them back", async ({ page }) => {
  const asked = await mock(page);
  await openPage(page, "/admin/history?jingles=1", { width: 1280 }, "light");
  await expect(page.getByRole("switch", { name: "Show jingles" })).toBeChecked();
  await expect.poll(() => asked.at(-1)).toBe("jingles=1");
  await page.getByLabel("To", { exact: true }).fill("2026-01-01");
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await expect(page).toHaveURL(/to=2026-01-01/);
  await page.goBack();
  await expect(page).not.toHaveURL(/to=/);
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");
});

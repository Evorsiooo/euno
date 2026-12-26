import { expect, test, type Page } from "@playwright/test";
import { json, id, open, fresh } from "./libraryMocks";
import { signedIn } from "./sessionMock";
import { measureWidth, THEMES, WIDTHS } from "./uiHelpers";

test.beforeEach(({ page }) => signedIn(page));

/** The song trash (ux-spec 5.2). The trash routes are answered by a small in-test store. */

const row = (n: number, title: string, artist: string) => ({ id: id(n), title, artist, durationMs: 185_000, bytes: 4_000_000, deletedAtUtcMs: Date.UTC(2026, 11, 20 + n) });

async function mockTrash(page: Page, rows = [row(2, "Night drive", "Bob"), row(1, "A".repeat(60), "")]) {
  const store = { rows, posts: [] as { path: string; ids?: string[] }[] };
  await page.route("**/api/admin/trash**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET") return json(route, 200, { ok: true, tracks: store.rows, next: null, total: store.rows.length, bytes: store.rows.length * 4_000_000, keepDays: 30 });
    const body = JSON.parse(request.postData() ?? "{}") as { ids?: string[] };
    store.posts.push({ path, ...body });
    store.rows = path.endsWith("/empty") ? [] : store.rows.filter((t) => !body.ids?.includes(t.id));
    return json(route, 200, { ok: true, restored: 1, taken: body.ids?.length ?? 0, removed: 1, more: false });
  });
  return store;
}

async function openTrash(page: Page, width = 1280, theme: "light" | "dark" = "light") {
  await open(page, fresh(), width, theme);
  await page.getByRole("button", { name: "Trash", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trash" })).toBeVisible();
}

test("songs are restored, or deleted for good only after a question", async ({ page }) => {
  const store = await mockTrash(page);
  await openTrash(page);
  await expect(page.getByText("2 songs, 8 MB. Songs here are deleted for good after 30 days.")).toBeVisible();
  await page.getByRole("checkbox", { name: "Select Night drive" }).click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("checkbox", { name: "Select Night drive" })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Select all shown songs" }).click();
  await page.getByRole("button", { name: "Delete for good" }).click();
  expect(store.posts).toHaveLength(1);
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByText("The trash is empty.")).toBeVisible();
  expect(store.posts.map((p) => [p.path, p.ids?.length])).toEqual([["/api/admin/trash/restore", 1], ["/api/admin/trash/delete", 1]]);
  await page.getByRole("button", { name: "Back to Library" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
});

test("Empty trash asks first", async ({ page }) => {
  const store = await mockTrash(page);
  await openTrash(page);
  await page.getByRole("button", { name: "Empty trash" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByText("The trash is empty.")).toBeVisible();
  expect(store.posts.map((p) => p.path)).toEqual(["/api/admin/trash/empty"]);
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits at ${width}px, ${theme}`, async ({ page }) => {
      await mockTrash(page);
      await openTrash(page, width, theme);
      await page.getByRole("checkbox", { name: "Select Night drive" }).click();
      const measured = await measureWidth(page);
      expect(measured.overflowing).toEqual([]);
      expect(measured.scrollWidth).toBeLessThanOrEqual(measured.clientWidth);
      if (process.env.SHOTS !== undefined) await page.screenshot({ path: `${process.env.SHOTS}/trash-${width}-${theme}.png` });
    });
  }
}

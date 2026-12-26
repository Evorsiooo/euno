import { expect, test, type Page, type Route } from "@playwright/test";
import { signedIn } from "./sessionMock";
import { measureWidth, openPage, THEMES, WIDTHS, type Theme } from "./uiHelpers";

test.beforeEach(({ page }) => signedIn(page));

/** Backups (ux-spec 6). The backup routes are answered by a small in-test store. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const saved = { everyHours: 24, keep: 7, preset: "light", requestsPerStep: 30, rowsPerPiece: 200, visitSeconds: 20, stepSeconds: 60, attempts: 5 };
const row = (n: number, preset: string, beforeRestore = false) => ({ id: `backup-${n}`, atUtcMs: Date.UTC(2026, 11, 20 + n, 9, 30), preset, rows: 400, files: 120, bytes: 640_000_000, beforeRestore });
const storage = { endpointUrl: "https://account.r2.cloudflarestorage.com", bucket: "station-backups", usable: true };

async function mockBackups(page: Page, connected = true) {
  const store = { storage: connected ? storage : null, progress: null as null | Record<string, unknown>, posts: [] as { action: string; body: unknown }[] };
  await page.route("**/api/admin/settings-form", (route) => json(route, { ok: true, groups: [] }));
  await page.route("**/api/admin/settings/backups", (route) => json(route, { ok: true, settings: saved }));
  await page.route("**/api/admin/backups**", (route) => {
    const request = route.request();
    if (request.method() === "GET") return json(route, { ok: true, storage: store.storage, progress: store.progress, preset: "light", lastFinishedUtcMs: store.storage === null ? null : Date.UTC(2026, 11, 23, 9, 30), error: null, backups: store.storage === null ? [] : [row(3, "light"), row(2, "full"), row(1, "light", true)] });
    const action = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    if (action === "step") {
      // A restore ends on its first step, with one song it could not find.
      store.progress = { kind: "restore", phase: "done", files: 0, missing: 1, names: ["Bob - Night drive"] };
      return json(route, { ok: true, progress: store.progress });
    }
    store.posts.push({ action, body: request.postDataJSON() });
    if (action === "storage") store.storage = storage;
    if (action === "restore") store.progress = { kind: "restore", phase: "rows", files: 0 };
    return json(route, { ok: true });
  });
  return store;
}

async function openBackups(page: Page, width = 1280, theme: Theme = "light") {
  await openPage(page, "/admin/settings/storage?view=backups", { width, height: 1100 }, theme);
  await expect(page.getByRole("heading", { level: 1, name: "Backups" })).toBeVisible();
}

test("a storage is connected only with every field filled in", async ({ page }) => {
  const store = await mockBackups(page, false);
  await openBackups(page);
  const form = page.getByRole("form", { name: "Backup storage" });
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(form.getByText("Fill in every field.")).toBeVisible();
  for (const [label, value] of Object.entries({ "Service address": "https://s3.example.com", Region: "auto", Bucket: "backups", "Access key ID": "id", "Secret access key": "private" })) await form.getByLabel(label).fill(value);
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("button", { name: "Back up now" })).toBeVisible();
  expect(store.posts.map((post) => post.action)).toEqual(["storage"]);
});

test("restoring asks first, runs while the page is open and names what is missing", async ({ page }) => {
  const store = await mockBackups(page);
  await openBackups(page);
  await page.getByRole("button", { name: /^Restore the backup of 23 Dec/ }).click();
  expect(store.posts).toEqual([]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("Restored. 1 file could not be found.")).toBeVisible();
  await expect(page.getByText("Bob - Night drive")).toBeVisible();
  expect(store.posts).toEqual([{ action: "restore", body: { id: "backup-3" } }]);
});

test("the Storage page leads to backups and back", async ({ page }) => {
  await mockBackups(page);
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets: [] }));
  await openPage(page, "/admin/settings/storage", { width: 1280 }, "light");
  await page.getByRole("button", { name: "Backups" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Backups" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Storage" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Storage" })).toBeVisible();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits at ${width}px, ${theme}`, async ({ page }) => {
      await mockBackups(page);
      await openBackups(page, width, theme);
      await expect(page.getByRole("button", { name: "Back up now" })).toBeVisible();
      const measured = await measureWidth(page);
      expect(measured.overflowing).toEqual([]);
      expect(measured.scrollWidth).toBeLessThanOrEqual(measured.clientWidth);
      if (process.env.SHOTS !== undefined) await page.screenshot({ path: `${process.env.SHOTS}/backups-${width}-${theme}.png`, fullPage: true });
    });
  }
}

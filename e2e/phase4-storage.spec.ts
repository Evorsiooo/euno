import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4: the Storage settings page. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const main = { id: "primary", name: null as string | null, usable: true, provider: "s3", enabled: true, usedBytes: 2_340_000_000, softCapBytes: 10_000_000_000 };
const settings = { primaryEnabled: true, primaryPriority: 0, primarySoftCapBytes: 10_000_000_000, maxAddedTargets: 5, warnAtPercent: 90 };

async function mock(page: Page, targets = [main]): Promise<unknown[]> {
  const sent: unknown[] = [];
  await page.route("**/api/admin/storage", (route) => json(route, { ok: true, targets }));
  await page.route("**/api/admin/storage/test", (route) => {
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true, connected: false });
  });
  await page.route("**/api/admin/settings/storage", (route) => {
    if (route.request().method() !== "PUT") return json(route, { ok: true, settings });
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  return sent;
}

test("shows what is used, tests the connection and saves a new cap", async ({ page }) => {
  const sent = await mock(page);
  await openPage(page, "/admin/settings/storage", { width: 1280 }, "light");
  await expect(page.getByText("2.3 GB used of 10 GB, estimated by Euno.")).toBeVisible();
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("Could not connect. Check the details and try again.")).toBeVisible();
  await page.getByLabel("Stop uploading at (GB)").fill("8.5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual([{ targetId: "primary" }, { ...settings, primarySoftCapBytes: 8_500_000_000 }]);
});

test("says when there is no storage", async ({ page }) => {
  await mock(page, []);
  await openPage(page, "/admin/settings/storage", { width: 375 }, "dark");
  await expect(page.getByText("No storage yet")).toBeVisible();
});

test("the number of added storages can be changed with no main storage", async ({ page }) => {
  const sent = await mock(page, []);
  await openPage(page, "/admin/settings/storage", { width: 1280 }, "light");
  await expect(page.getByLabel("Stop uploading at (GB)")).toHaveCount(0);
  await page.getByLabel("Most storages that can be added").fill("8");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual([{ ...settings, maxAddedTargets: 8 }]);
});

const second = { id: "added-1", name: "Second", usable: true, provider: "s3", enabled: true, usedBytes: 0, softCapBytes: 5_000_000_000 };

test("adds a storage, keeps what was typed when refused, and clears it once saved", async ({ page }) => {
  await mock(page, []);
  const sent: unknown[] = [];
  let status = 400;
  await page.route("**/api/admin/storage/add", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ ok: status === 200 }) });
  });
  await openPage(page, "/admin/settings/storage", { width: 375 }, "light");
  const open = page.getByRole("button", { name: "Add storage" }).first();
  await open.click();
  const form = page.getByRole("form", { name: "Add storage" });
  await form.getByRole("button", { name: "Add storage" }).click();
  await expect(form.getByText("Fill in every field.", { exact: false })).toBeVisible();
  await form.getByRole("radio", { name: "Other S3 storage" }).check();
  const typed = { Name: "Second", "Service address": "https://s3.example.com", Region: "auto", Bucket: "media", "Public address": "https://files.example.com", "Access key ID": "id", "Secret access key": "private" };
  for (const [label, value] of Object.entries(typed)) await form.getByLabel(label, { exact: true }).fill(value);
  await form.getByRole("button", { name: "Add storage" }).click();
  await expect(form.getByText("Check the details and try again.")).toBeVisible();
  await expect(form.getByLabel("Bucket", { exact: true })).toHaveValue("media");
  status = 200;
  await form.getByRole("button", { name: "Add storage" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await open.click();
  await expect(form.getByLabel("Bucket", { exact: true })).toHaveValue("");
  expect(sent[1]).toMatchObject({ name: "Second", softCapBytes: 10_000_000_000, secretAccessKey: "private" });
});

test("asks before removing an added storage and says why it cannot", async ({ page }) => {
  await mock(page, [main, second]);
  await page.route("**/api/admin/storage/remove", (route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "IN_USE" } }) }));
  await openPage(page, "/admin/settings/storage", { width: 1280 }, "dark");
  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove storage" }).click();
  await expect(page.getByText("Files are still stored there")).toBeVisible();
});

test("an added storage is saved from the bar that appears once something changes", async ({ page }) => {
  await mock(page, [second]);
  const sent: unknown[] = [];
  await page.route("**/api/admin/storage/change", (route) => {
    sent.push(route.request().postDataJSON());
    return json(route, { ok: true });
  });
  await openPage(page, "/admin/settings/storage", { width: 375 }, "light");
  const form = page.getByRole("form", { name: "Settings for Second" });
  await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);
  await form.getByLabel("Stop uploading at (GB)").fill("7");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByText("Saved.", { exact: true })).toBeVisible();
  expect(sent).toEqual([{ targetId: "added-1", softCapBytes: 7_000_000_000, enabled: true }]);
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`fits without sideways scrolling at ${width}px, ${theme}`, async ({ page }) => {
      await mock(page, [main, { ...second, name: "A very long storage name that goes on and on without stopping", usable: false }]);
      await openPage(page, "/admin/settings/storage", { width }, theme);
      await expect(page.getByRole("button", { name: "Test connection" }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

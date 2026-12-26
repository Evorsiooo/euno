import { expect, test, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Phase 4: the station logo, chosen on the Station page and shown beside the name. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
// A 1x1 png.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

test("a saved logo is uploaded and appears beside the station name", async ({ page }) => {
  let logoUrl: string | null = null;
  const calls: string[] = [];
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, logoUrl, settings: { images: { maxUploadBytes: 1_000_000, maxDimensionPx: 1024, qualityPercent: 85 } } }));
  await page.route("**/api/admin/settings/station", (route) => json(route, { ok: true, settings: { name: "Test FM", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 } }));
  await page.route("**/api/admin/images/**", (route) => {
    const step = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    calls.push(step);
    if (step === "attach") logoUrl = `data:image/png;base64,${PNG.toString("base64")}`;
    return json(route, step === "start" ? { ok: true, status: "stored" } : { ok: true, url: null });
  });
  await openPage(page, "/admin/settings/station", { width: 1280, height: 900 }, "light");
  await page.getByLabel("Square logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(calls).toEqual(["start", "attach"]);
  await expect(page.getByTestId("brand-row").locator("img")).toBeVisible();
});

test("a picture chosen and not saved is asked about before the page is left", async ({ page }) => {
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, logoUrl: null, settings: {} }));
  await page.route("**/api/admin/settings/station", (route) => json(route, { ok: true, settings: { name: "Test FM", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 } }));
  await openPage(page, "/admin/settings/station", { width: 1280, height: 900 }, "light");
  await page.getByLabel("Square logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
});

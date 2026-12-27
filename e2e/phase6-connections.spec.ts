import { expect, test, type Page } from "@playwright/test";
import { answers } from "./stationMock";
import { openPage } from "./uiHelpers";

const field = (name: string, label: string, secret: boolean, set = false) => ({ name, label, secret, optional: false, value: "", set });
const connections = (saved: boolean) => [
  { id: "voiceDaily", title: "Daily voice", about: "Live voice through Daily.", sensitive: false, configured: saved, readable: true, fields: [field("DAILY_API_KEY", "API key", true, saved)] },
  { id: "siteSignIn", title: "Sign-in from your own website", about: "A shared secret.", sensitive: true, configured: false, readable: true, fields: [field("CROSS_ORIGIN_SSO_SECRET", "Shared secret", true)] },
];

/** The server is answered by the test: it refuses a password that is not "right". */
async function open(page: Page, path: string, posted: unknown[]) {
  let saved = false;
  await answers(page, "admin");
  await page.route("**/api/admin/connections", (route) => route.fulfill({ json: { ok: true, connections: connections(saved) } }));
  await page.route("**/api/admin/connections/save", (route) => {
    const body = route.request().postDataJSON() as { currentPassword?: string };
    posted.push(body);
    if (body.currentPassword !== undefined && body.currentPassword !== "right") return route.fulfill({ status: 403, json: { ok: false } });
    saved = true;
    return route.fulfill({ json: { ok: true } });
  });
  await openPage(page, path, { width: 1280, height: 900 }, "light");
}

test("a voice key is saved, and the box is emptied afterwards", async ({ page }) => {
  const posted: unknown[] = [];
  await open(page, "/admin/settings/voice", posted);
  await page.getByText("Daily voice").click();
  await page.getByLabel("API key").fill("abc123");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Daily voice").locator("..")).toContainText("Set up");
  expect(posted).toEqual([{ id: "voiceDaily", values: { DAILY_API_KEY: "abc123" } }]);
  await expect(page.getByLabel("API key")).toHaveValue("");
});

test("a sign-in change asks for the password, and a wrong one keeps what was typed", async ({ page }) => {
  const posted: unknown[] = [];
  await open(page, "/admin/settings/advanced", posted);
  await page.getByText("Sign-in from your own website").click();
  await page.getByLabel("Shared secret").fill("x".repeat(32));
  // The password is asked in a popup, only once the change is being saved.
  await expect(page.getByLabel("Your Euno password")).toHaveCount(0);
  await page.getByRole("button", { name: "Save changes" }).click();
  const popup = page.getByRole("dialog");
  await popup.getByLabel("Your Euno password").fill("wrong");
  await popup.getByRole("button", { name: "Save", exact: true }).click();
  await expect(popup.getByText("Check your Euno password and try again.")).toBeVisible();
  await popup.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Shared secret")).toHaveValue("x".repeat(32));
  await page.getByRole("button", { name: "Save changes" }).click();
  await popup.getByLabel("Your Euno password").fill("right");
  await popup.getByRole("button", { name: "Save", exact: true }).click();
  await expect(popup).toHaveCount(0);
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
});

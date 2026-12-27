import { expect, test, type Page, type Route } from "@playwright/test";
import { signedIn } from "./sessionMock";
import { openPage, THEMES } from "./uiHelpers";

/** Phase 5: AI control. The connected apps on the Modules page and the Allow screen. The reads are answered by the test. */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const ASKED = "client_id=abc&redirect_uri=http%3A%2F%2F127.0.0.1%3A4000%2Fcb&response_type=code&code_challenge=x&code_challenge_method=S256&state=s1";

async function stub(page: Page) {
  const sent: unknown[] = [];
  let connections = [{ id: "one", app: "Claude", who: "sam", mine: true, createdAtUtcMs: Date.parse("2026-03-02T10:00:00Z") }];
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, settings: { modules: { enabled: ["mcp"] }, homepage: { blocks: [], links: [] } } }));
  await page.route("**/api/admin/settings/modules", (route) => json(route, { ok: true, settings: { enabled: ["mcp"] } }));
  await page.route("**/api/admin/install", (route) => json(route, { ok: true, kind: null, job: null, limits: { pollSeconds: 5 }, ready: null }));
  await page.route("**/api/admin/settings/module-mcp", (route) => json(route, { ok: true, settings: {}, form: { key: "module-mcp", fields: {}, defaults: {} } }));
  await page.route("**/api/modules/mcp/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === "POST") sent.push(route.request().postDataJSON());
    if (pathname.endsWith("/connections")) return json(route, { ok: true, address: "https://radio.example.com/mcp", connections });
    if (pathname.endsWith("/disconnect")) connections = [];
    if (pathname.endsWith("/request")) return json(route, { ok: true, app: "Claude", returnsTo: "127.0.0.1:4000" });
    if (pathname.endsWith("/answer")) return json(route, { ok: true, redirect: "/schedule?done=1" });
    return json(route, { ok: true });
  });
  return sent;
}

function watch(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") errors.push(message.text());
  });
  return errors;
}

const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS !== undefined) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

for (const theme of THEMES) {
  for (const width of [375, 1280]) {
    test(`an admin sees and disconnects an app at ${width}px, ${theme}`, async ({ page }) => {
      const errors = watch(page);
      await signedIn(page);
      await stub(page);
      await openPage(page, "/admin/settings/modules", { width, height: 900 }, theme);
      await page.getByText("AI control settings").click();
      const row = page.getByRole("listitem", { name: "Claude" });
      await expect(row.getByText(/by sam/)).toBeVisible();
      await fits(page);
      await row.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await shot(page, `apps-${width}-${theme}`);
      await row.getByRole("button", { name: "Disconnect" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect" }).click();
      await expect(page.getByText("Nothing is connected.")).toBeVisible();
      expect(errors).toEqual([]);
    });

    test(`the Allow screen asks once at ${width}px, ${theme}`, async ({ page }) => {
      const errors = watch(page);
      await signedIn(page);
      const sent = await stub(page);
      await openPage(page, `/connect-ai?${ASKED}`, { width, height: 800 }, theme);
      await expect(page.getByRole("heading", { level: 1, name: "Connect an app" })).toBeVisible();
      await expect(page.getByRole("checkbox")).toHaveCount(0);
      await fits(page);
      await shot(page, `allow-${width}-${theme}`);
      await page.getByRole("button", { name: "Allow" }).click();
      await page.waitForURL("**/schedule?done=1");
      expect(sent).toMatchObject([{ allow: true, request: { client_id: "abc", state: "s1" } }]);
      expect(errors).toEqual([]);
    });
  }
}

test("a signed-out person signs in first and comes back to the request", async ({ page }) => {
  await page.route("**/api/auth/session", (route) => json(route, { ok: false }, 401));
  await stub(page);
  await openPage(page, `/connect-ai?${ASKED}`, { width: 375, height: 800 }, "light");
  await page.waitForURL("**/sign-in?next=*");
  expect(new URL(page.url()).searchParams.get("next")).toBe(`/connect-ai?${ASKED}`);
});

for (const theme of THEMES) {
  for (const width of [375, 1280]) {
    test(`a DJ takes a connection back in Your settings at ${width}px, ${theme}`, async ({ page }) => {
      await signedIn(page, "dj");
      await stub(page);
      await openPage(page, "/studio", { width, height: 900 }, theme);
      await expect(page.getByRole("heading", { name: "Your connected apps" })).toHaveCount(0);
      if (width < 768) await page.getByRole("button", { name: "Open menu" }).click();
      await page.getByRole("button", { name: "Your settings" }).filter({ visible: true }).click();
      const row = page.getByRole("listitem", { name: "Claude" });
      await row.scrollIntoViewIfNeeded();
      await fits(page);
      await shot(page, `settings-${width}-${theme}`);
      await row.getByRole("button", { name: "Disconnect" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect" }).click();
      await expect(page.getByRole("heading", { name: "Your connected apps" })).toBeHidden();
    });
  }
}

test("a listener's settings ask nothing of AI control", async ({ page }) => {
  // A public page only asks who is signed in when this browser remembers a sign-in.
  await page.addInitScript(() => window.localStorage.setItem("euno:signed-in", "1"));
  await signedIn(page, "listener");
  await stub(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/modules/mcp/")) asked.push(request.url());
  });
  await openPage(page, "/", { width: 1280, height: 900 }, "light");
  // The public site has no menu bar: the account is behind the corner button.
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "Your settings" }).filter({ visible: true }).click();
  await expect(page.getByRole("heading", { name: "Display" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
});

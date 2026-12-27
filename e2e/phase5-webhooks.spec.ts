import { expect, test, type Page, type Route } from "@playwright/test";
import { signedIn } from "./sessionMock";
import { openPage, THEMES } from "./uiHelpers";

/** Phase 5: the webhook addresses on the Modules page. The reads are answered by the test. */

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function stub(page: Page) {
  const list: Record<string, unknown>[] = [];
  const sent: unknown[] = [];
  await page.route("**/api/station-settings", (route) => json(route, { ok: true, settings: { modules: { enabled: ["webhooks"] }, homepage: { blocks: [], links: [] } } }));
  await page.route("**/api/admin/settings/modules", (route) => json(route, { ok: true, settings: { enabled: ["webhooks"] } }));
  await page.route("**/api/admin/install", (route) => json(route, { ok: true, kind: null, job: null, limits: { pollSeconds: 5 }, ready: null }));
  await page.route("**/api/admin/settings/module-webhooks", (route) => json(route, { ok: true, settings: {}, form: { key: "module-webhooks", fields: {}, defaults: {} } }));
  await page.route("**/api/modules/webhooks/addresses**", (route) => {
    const method = route.request().method();
    if (method === "GET") return json(route, { ok: true, addresses: list, milestones: false });
    sent.push(route.request().postDataJSON());
    if (route.request().url().endsWith("/test")) return json(route, { ok: true, delivered: true, status: 204 });
    if (route.request().url().endsWith("/remove")) list.length = 0;
    else list.push({ id: "one", address: "https://discord.com/…k3Yz", kind: "discord", events: ["track.changed", "show.started"], lastOk: null, lastStatus: null, lastAtUtcMs: null });
    return json(route, { ok: true });
  });
  return sent;
}

for (const theme of THEMES) {
  for (const width of [375, 1280]) {
    test(`an admin adds, tries and removes an address at ${width}px, ${theme}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (message) => {
        if (message.type() === "error" || message.type() === "warning") errors.push(message.text());
      });
      await signedIn(page);
      const sent = await stub(page);
      await openPage(page, "/admin/settings/modules", { width, height: 900 }, theme);
      await page.getByText("Webhooks settings").click();
      await expect(page.getByText("No webhooks yet.")).toBeVisible();
      await page.getByLabel("Address", { exact: true }).fill("https://discord.com/api/webhooks/1/abck3Yz");
      await page.getByRole("button", { name: "Add address" }).click();
      const row = page.getByRole("listitem", { name: "Discord https://discord.com/…k3Yz" });
      await row.getByRole("button", { name: "Send test" }).click();
      await expect(row.getByText("The test message arrived.")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      if (process.env.SHOTS !== undefined) {
        await row.evaluate((node) => node.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: `${process.env.SHOTS}/webhooks-${width}-${theme}.png` });
      }
      await row.getByRole("button", { name: "Remove" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
      await expect(page.getByText("No webhooks yet.")).toBeVisible();
      expect(sent).toMatchObject([{ kind: "discord", events: ["track.changed", "show.started"] }, { id: "one" }, { id: "one" }]);
      expect(errors).toEqual([]);
    });
  }
}

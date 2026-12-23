import { expect, test, type Page, type Route } from "@playwright/test";
import { fresh, goLive, open } from "./liveHelpers";
import { openPage, THEMES, WIDTHS } from "./uiHelpers";

/** Phase 5: calling a show, on Home and on the live desk. The server and the microphone are stand-ins. */

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const settings = { ok: true, settings: { modules: { enabled: ["call-ins"] }, homepage: { blocks: [], links: [] } } };

async function home(page: Page, taking: boolean): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => Promise.resolve({ getAudioTracks: () => [{ enabled: true, stop: () => {} }] }) } });
  });
  await page.route("**/api/station-settings", (route) => json(route, settings));
  await page.route("**/api/modules/call-ins/open", (route) => json(route, { ok: true, open: taking, openPollSeconds: 30 }));
  await page.route("**/api/modules/call-ins/ask", (route) => json(route, { ok: true, id: "c1", key: "k1", pollSeconds: 3, renewBeforeSeconds: 30 }));
  await page.route("**/api/modules/call-ins/mine", (route) => json(route, { ok: true, status: "waiting", muted: false, providerId: null }));
  await page.route("**/api/modules/call-ins/leave", (route) => json(route, { ok: true }));
}

const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("Home shows nothing about calls until a DJ takes them", async ({ page }) => {
  await home(page, false);
  const answered = page.waitForResponse("**/api/modules/call-ins/open");
  await openPage(page, "/", { width: 375 }, "light");
  await answered;
  await expect(page.getByRole("heading", { name: "Call the show" })).toBeHidden();
});

for (const theme of THEMES) {
  for (const width of WIDTHS) {
    test(`calling and waiting fit at ${width}px, ${theme}`, async ({ page }) => {
      await home(page, true);
      await openPage(page, "/", { width }, theme);
      await page.getByLabel("Your name").fill("Averyveryverylongnamewithoutspaces");
      await noSideways(page);
      await page.getByRole("button", { name: "Call", exact: true }).click();
      await expect(page.getByText("Waiting for the DJ.")).toBeVisible();
      await noSideways(page);
      await page.getByRole("button", { name: "Leave" }).click();
      await expect(page.getByLabel("Your name")).toBeVisible();
    });
  }
}

for (const width of [375, 768, 1280]) {
  test(`on the live desk a waiting caller sits under On air, above the pads and the music, at ${width}px`, async ({ page }) => {
    const mock = fresh();
    await page.route("**/api/modules/call-ins/desk", (route) => json(route, { ok: true, live: true, open: true, callers: [{ id: "c1", name: "Mina", status: "waiting", muted: false }, { id: "c2", name: "Averyveryverylongnamewith", status: "air", muted: true }], deskPollSeconds: 5 }));
    await open(page, mock, width);
    // Registered after the desk's own stand-ins, so it answers first.
    await page.route("**/api/station-settings", (route) => json(route, settings));
    await page.reload();
    await goLive(page);
    const call = page.getByRole("button", { name: "Put on air: Mina" });
    await expect(call).toBeVisible();
    const top = async (name: string) => (await page.getByRole("heading", { name, exact: true }).boundingBox())?.y ?? 0;
    expect(await top("On air")).toBeLessThan(await top("Calls"));
    expect(await top("Calls")).toBeLessThan(await top("Jingle pads"));
    await expect(call).toBeInViewport();
    // A badge squashed by the buttons beside it grows tall.
    expect((await page.getByText("Muted", { exact: true }).boundingBox())?.height ?? 99).toBeLessThan(32);
    await noSideways(page);
  });
}

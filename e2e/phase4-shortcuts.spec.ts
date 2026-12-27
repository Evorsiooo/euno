import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** A live show with a queue and no voice; `sent` collects the commands. */
async function live(page: Page, sent: string[]): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: () => {
          const context = new AudioContext();
          return Promise.resolve(context.createMediaStreamDestination().stream);
        },
      },
    });
  });
  await page.route("**/api/**", (route) => json(route, 200, { ok: true, settings: {} }));
  await page.route("**/api/studio/voice/**", (route) => json(route, 503, { ok: false }));
  await page.route("**/api/auth/session", (route) => json(route, 200, { ok: true, user: { username: "sam", role: "dj" } }));
  await page.route("**/api/studio/lease/**", (route) => json(route, 200, { ok: true, lease: { epoch: 1 }, ttlSeconds: 60 }));
  await page.route("**/api/studio/queue?**", (route) =>
    json(route, 200, { ok: true, serverTimeUtcMs: Date.now(), items: [{ itemId: "a", title: "On now", artist: "", startUtcMs: Date.now(), durationMs: 200_000, changeable: false }] }),
  );
  await page.route("**/api/studio/command", (route) => {
    sent.push((JSON.parse(route.request().postData() ?? "{}") as { command: { type: string } }).command.type);
    return json(route, 200, { ok: true, seq: sent.length, sessionId: "show-1" });
  });
  await openPage(page, "/studio", { width: 1280, height: 800 }, "light");
  await page.getByRole("button", { name: "Go live" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Go live" }).click();
  await expect(page.getByText("On now")).toBeVisible();
}

test("shortcuts do nothing until turned on, then mute and skip, and a key can be changed", async ({ page }) => {
  const sent: string[] = [];
  await live(page, sent);
  await page.keyboard.press("m");
  await page.keyboard.press("s");
  await expect(page.getByRole("button", { name: "Mute", exact: true })).toBeVisible();
  expect(sent).toEqual(["broadcast.start"]);

  const keys = async () => page.getByRole("button", { name: "Shortcuts", exact: true }).click();
  const close = async () => {
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await keys();
  await page.getByRole("switch", { name: "Shortcuts" }).click();
  await close();
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Unmute" })).toBeVisible();
  await page.keyboard.press("s");
  await expect.poll(() => sent).toEqual(["broadcast.start", "autodj.skip"]);

  await keys();
  await page.getByLabel("Skip", { exact: true }).fill("m");
  await expect(page.getByText("That key is already used.")).toBeVisible();
  await page.getByLabel("Mute or unmute").fill("k");
  await close();
  // Typing in a field was not a shortcut.
  await expect(page.getByRole("button", { name: "Unmute" })).toBeVisible();
  await page.keyboard.press("k");
  await expect(page.getByRole("button", { name: "Mute", exact: true })).toBeVisible();
});

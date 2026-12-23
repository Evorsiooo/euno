import { expect, test, type Page } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** DG5: text works at 200% size, and focus is never hidden behind a sticky or fixed bar (WCAG 1.4.4, 2.4.11). */

const PAGES = ["/", "/schedule", "/replays", "/studio", "/admin", "/admin/users", "/admin/history", "/admin/library", "/admin/playlists", "/admin/schedule",
  "/admin/settings/station", "/admin/settings/appearance", "/admin/settings/homepage", "/admin/settings/storage", "/admin/settings/voice", "/admin/settings/limits", "/admin/settings/audit-log", "/admin/settings/rotation", "/admin/settings/studio-defaults", "/admin/settings/modules", "/admin/settings/updates", "/admin/settings/advanced", "/studio/audio-check", "/embed"];

const LONG = "A very long name that has to wrap somewhere Averyveryverylongwordwithoutanyspaces";

/** A few long rows on the list screens, so large text is tried on real content and not only on empty screens. */
async function rows(page: Page): Promise<void> {
  const answer = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/admin/users**", (route) => route.fulfill(answer({ ok: true, users: [{ username: LONG, role: "dj", createdAtUtcMs: 1_700_000_000_000, you: false }], next: null })));
  await page.route("**/api/admin/history**", (route) => route.fulfill(answer({ ok: true, entries: [{ startedAtUtcMs: 1_700_000_000_000, title: LONG, artist: LONG, isJingle: false, djName: LONG }], next: 1 })));
  await page.route("**/api/admin/audit**", (route) => route.fulfill(answer({ ok: true, entries: [{ atUtcMs: 1_700_000_000_000, actor: LONG, actorKind: "user", action: "account.create", target: LONG }], next: 1 })));
}

async function enlarged(page: Page, path: string, width: number): Promise<void> {
  await rows(page);
  await openPage(page, path, { width, height: 720 }, "light");
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await page.waitForTimeout(200);
}

/** Tabs through the page and names every focused control that something else covers. */
async function hidden(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press("Tab");
    // The app brings a hidden control into view on the next frame.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const covered = await page.evaluate(() => {
      const at = document.activeElement;
      if (!(at instanceof HTMLElement) || at === document.body) return null;
      const box = at.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return null;
      const points = [[box.left + box.width / 2, box.top + box.height / 2], [box.left + 2, box.top + 2], [box.right - 2, box.bottom - 2]];
      const seen = points.some(([x = 0, y = 0]) => {
        const top = document.elementFromPoint(x, y);
        return top !== null && (at.contains(top) || top.contains(at) || at.closest("label")?.contains(top) === true);
      });
      return seen ? null : `${at.tagName} ${at.getAttribute("aria-label") ?? at.textContent?.slice(0, 40) ?? ""} at ${Math.round(box.left)},${Math.round(box.top)}`;
    });
    if (covered !== null) found.push(covered);
  }
  return found;
}

for (const width of [375, 1280]) {
  for (const path of PAGES) {
    test(`${path} at 200% text, ${width}px: no sideways scroll, focus stays in sight`, async ({ page }) => {
      await enlarged(page, path, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "sideways scroll").toBeLessThanOrEqual(0);
      expect(await hidden(page)).toEqual([]);
    });
  }
}

test("a control focused behind a bar that stays put is brought into view", async ({ page }) => {
  await enlarged(page, "/replays", 375);
  const link = page.getByRole("contentinfo").getByRole("link", { name: "Sign in" });
  await page.keyboard.press("Tab");
  // As WebKit does: focus moves and the page does not.
  await page.evaluate(() => window.scrollTo(0, 0));
  await link.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
  await expect
    .poll(() => link.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return top !== null && element.contains(top);
    }))
    .toBe(true);
});

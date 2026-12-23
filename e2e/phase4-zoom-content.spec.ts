import { expect, test, type Locator, type Page } from "@playwright/test";
import * as library from "./libraryMocks";
import * as live from "./liveHelpers";
import * as playlists from "./playlistMocks";
import { signedIn } from "./sessionMock";

/** DG5 with real content: at 200% text on a phone, names are read whole and nothing runs off the screen. */

test.beforeEach(({ page }) => signedIn(page));

const enlarge = async (page: Page): Promise<void> => {
  await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
  await page.waitForTimeout(300);
};

/** The words are all there (nothing cut off), on screen, and not squeezed into a column of single letters. */
async function whole(target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.evaluate((element) => ({
    cut: element.scrollWidth - element.clientWidth > 1 || element.scrollHeight - element.clientHeight > 1,
    right: element.getBoundingClientRect().right,
    width: element.getBoundingClientRect().width,
    size: parseFloat(getComputedStyle(element).fontSize),
  }));
  expect(box.cut).toBe(false);
  expect(box.right).toBeLessThanOrEqual(375);
  expect(box.width).toBeGreaterThan(box.size * 2);
}

test("library rows and the jingle filter stay readable", async ({ page }) => {
  await library.open(page, library.fresh(), 375);
  await enlarge(page);
  await whole(page.getByText("Station ID", { exact: true }));
  await whole(page.getByRole("tab", { name: "Not jingles" }));
  await page.getByRole("button", { name: "Edit Morning", exact: true }).click();
  await expect(page.getByRole("button", { name: "Preview" })).toBeVisible();
  await whole(page.getByText("Morning", { exact: true }).last());
});

test("playlist tracks stay readable", async ({ page }) => {
  await playlists.open(page, playlists.fresh([playlists.item({ tracks: playlists.SONGS.map((song) => song.id) })]), 375);
  await playlists.row(page, "Morning mix").click();
  await enlarge(page);
  await whole(page.getByRole("list", { name: "Tracks in this playlist" }).getByText("Song 1", { exact: true }));
});

test("a live show's page and its bar on other pages stay readable", async ({ page }) => {
  await live.open(page, live.fresh(), 375);
  await live.goLive(page);
  await enlarge(page);
  await whole(page.getByText("Voice off", { exact: true }));
  await whole(page.getByRole("region", { name: "On air" }).getByText("sam", { exact: true }));
  await whole(page.getByRole("button", { name: "Weather" }));
  await page.evaluate(() => {
    history.pushState({}, "", "/admin/library");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const bar = page.locator("[data-onair]");
  await whole(bar.getByText("ON AIR", { exact: true }));
  await whole(bar.getByRole("link", { name: "Return to Studio" }));
});

test("with normal text the live page keeps the mic beside the name and the cover in Add music", async ({ page }) => {
  await live.open(page, live.fresh(), 1280);
  await live.goLive(page);
  await expect(page.getByRole("list", { name: "Library tracks" }).locator("li span[aria-hidden]").first()).toBeVisible();
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const onAir = page.getByRole("region", { name: "On air" });
    const name = await onAir.getByText("sam", { exact: true }).boundingBox();
    const mic = await onAir.getByRole("button", { name: /mute|microphone/i }).boundingBox();
    expect(mic!.y, `${width}px`).toBeLessThan(name!.y + name!.height);
  }
});

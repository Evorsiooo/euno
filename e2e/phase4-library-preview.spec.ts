import { expect, test, type Page } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** "Preview" in the Library's edit pane (ux-spec 5.2). */

const track = { id: "00000000-0000-0000-0000-000000000001", title: "Morning", artist: "Anna", album: "Day", durationMs: 185_000, cues: { startMs: null, introMs: null, outroMs: null, endMs: null }, isJingle: false, allowLoopMix: false };

async function openTrack(page: Page, preview: { status: number }) {
  await page.route("**/api/admin/library**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (!path.endsWith("/preview")) return route.fulfill({ json: { ok: true, tracks: [track], next: null } });
    const body = preview.status === 200 ? { ok: true, url: "/preview-test.wav" } : { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "x" } };
    return route.fulfill({ status: preview.status, json: body });
  });
  await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
  await page.getByRole("button", { name: "Edit Morning" }).click();
  return page.getByRole("region", { name: "Edit track" });
}

/** One second of silence. */
function silence(): Buffer {
  const data = 8_000;
  const wav = Buffer.alloc(44 + data, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + data, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24);
  wav.writeUInt32LE(8_000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(data, 40);
  return wav;
}

test("the Preview button shows a player for the track", async ({ page }) => {
  await page.route("**/preview-test.wav", (route) => route.fulfill({ status: 200, contentType: "audio/wav", body: silence() }));
  const pane = await openTrack(page, { status: 200 });
  await pane.getByRole("button", { name: "Preview" }).click();
  await expect(pane.locator("audio")).toHaveAttribute("src", "/preview-test.wav");
});

test("a failed preview says so and keeps the form", async ({ page }) => {
  const pane = await openTrack(page, { status: 503 });
  await pane.getByRole("button", { name: "Preview" }).click();
  await expect(pane.getByRole("alert")).toContainText("Could not play this track");
  await expect(pane.getByRole("button", { name: "Save changes" })).toBeVisible();
});

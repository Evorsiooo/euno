import { expect, test } from "@playwright/test";
import { fresh, goLive, json, open } from "./liveHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** The DJ's voice recorded for the replay, by the browser's real recorder. The server and storage are answered by the test. */

test("records what goes on air in short files and sends each to storage", async ({ page }) => {
  const sent: { type: string; bytes: number }[] = [];
  const noted: { durationMs: number }[] = [];
  await open(page, fresh());
  await page.route("**/api/studio/replays/voice?**", (route) => json(route, 200, { ok: true, replayId: "show", segmentSeconds: 1, bitsPerSecond: 64_000 }));
  await page.route("**/api/studio/replays/voice/upload", (route) => json(route, 200, { ok: true, uploadId: "u", uploadUrl: "/stored-voice", contentType: "audio/webm" }));
  await page.route("**/stored-voice", (route) => {
    sent.push({ type: route.request().headers()["content-type"] ?? "", bytes: route.request().postDataBuffer()?.length ?? 0 });
    return route.fulfill({ status: 200 });
  });
  await page.route("**/api/studio/replays/voice/finish", (route) => {
    noted.push(JSON.parse(route.request().postData() ?? "{}") as { durationMs: number });
    return json(route, 200, { ok: true });
  });
  // A microphone that really makes sound, so the browser has something to record.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const out = context.createMediaStreamDestination();
      const tone = context.createOscillator();
      tone.connect(out);
      tone.start();
      return out.stream;
    };
  });
  // The WebKit build the tests run on has no recorder at all (Safari has one). There the show must simply go on.
  const canRecord = await page.evaluate(() => typeof MediaRecorder !== "undefined");
  const asked = page.waitForResponse("**/api/studio/replays/voice?**");
  await goLive(page);
  if (!canRecord) {
    await asked;
    await page.getByRole("button", { name: "End broadcast" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "End broadcast" }).click();
    await expect(page.getByText("OFF AIR")).toBeVisible();
    expect(sent).toEqual([]);
    return;
  }
  await expect.poll(() => noted.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  expect(sent[0]!.type).toMatch(/^audio\/(mp4|webm|ogg)$/);
  expect(sent[0]!.bytes).toBeGreaterThan(500);
  expect(noted[0]!.durationMs).toBeGreaterThanOrEqual(900);
  await page.getByRole("button", { name: "End broadcast" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End broadcast" }).click();
});

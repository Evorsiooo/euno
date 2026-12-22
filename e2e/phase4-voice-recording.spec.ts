import { expect, test } from "@playwright/test";
import { fresh, goLive, json, open } from "./liveHelpers";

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
  const asked: string[] = [];
  page.on("request", (request) => {
    if (/replays\/voice|stored-voice/.test(request.url())) asked.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  await goLive(page);
  // What this browser's recorder does with such a track, to name the cause if nothing arrives.
  const probe = await page.evaluate(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const types = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
    try {
      const supported = types.filter((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, supported[0] === undefined ? {} : { mimeType: supported[0] });
      let bytes = 0;
      recorder.ondataavailable = (event) => (bytes += event.data.size);
      recorder.start();
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      await new Promise((resolve) => ((recorder.onstop = resolve), recorder.stop()));
      return { supported, type: recorder.mimeType, bytes };
    } catch (error) {
      return { error: String(error) };
    }
  });
  await expect.poll(() => noted.length, { timeout: 15_000, message: JSON.stringify({ probe, asked: asked.slice(0, 8) }) }).toBeGreaterThanOrEqual(2);
  expect(sent[0]!.type).toMatch(/^audio\/(mp4|webm|ogg)$/);
  expect(sent[0]!.bytes).toBeGreaterThan(500);
  expect(noted[0]!.durationMs).toBeGreaterThanOrEqual(900);
  await page.getByRole("button", { name: "End broadcast" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "End broadcast" }).click();
});

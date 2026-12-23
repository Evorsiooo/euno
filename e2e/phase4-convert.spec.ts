import { createServer } from "node:http";
import { expect, test, type Page, type Route } from "@playwright/test";
import { openPage } from "./uiHelpers";
import { signedIn } from "./sessionMock";

test.beforeEach(({ page }) => signedIn(page));

/** Adding a WAV: the browser turns it into an m4a before upload (ADR 0002). Everything in the page is real. */

const json = (route: Route, body: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });

/** Three seconds of a 440 Hz tone, 16-bit, in one of `channels` channels (the third is a 5.1 file's centre). */
function tone(channels = 1, toneChannel = 0): Buffer {
  const rate = 22_050;
  const samples = rate * 3;
  const frame = channels * 2;
  const wav = Buffer.alloc(44 + samples * frame);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * frame, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * frame, 28);
  wav.writeUInt16LE(frame, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * frame, 40);
  for (let i = 0; i < samples; i += 1) wav.writeInt16LE(Math.round(8_000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + i * frame + toneChannel * 2);
  return wav;
}

async function addTone(page: Page, wav = tone()) {
  const uploaded: Buffer[] = [];
  const kinds: string[] = [];
  // A real local server, because a routed request's body cannot be read in WebKit.
  const bucket = createServer((req, res) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-methods": "PUT", "access-control-allow-headers": "content-type, if-none-match" };
    if (req.method === "OPTIONS") return void res.writeHead(204, cors).end();
    const parts: Buffer[] = [];
    req.on("data", (chunk: Buffer) => void parts.push(chunk));
    req.on("end", () => {
      uploaded.push(Buffer.concat(parts));
      res.writeHead(200, cors).end();
    });
  });
  await new Promise<void>((resolve) => bucket.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(bucket.address() as { port: number }).port}/`;
  await page.route("**/api/admin/settings/**", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/admin/library**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") return json(route, { ok: true, tracks: [], next: null });
    const body = JSON.parse(request.postData() ?? "{}") as { files?: { hash: string; kind: string }[]; items?: { uploadId: string }[] };
    if (body.files !== undefined) {
      kinds.push(...body.files.map((file) => file.kind));
      return json(route, { ok: true, files: body.files.map((file) => ({ hash: file.hash, status: "upload", uploadId: "11111111-1111-1111-1111-111111111111", uploadUrl: `${url}${file.hash}`, contentType: "audio/mp4" })) });
    }
    return json(route, { ok: true, items: (body.items ?? []).map((item) => ({ uploadId: item.uploadId, status: "added", trackId: "t" })) });
  });
  await openPage(page, "/admin/library", { width: 1280, height: 800 }, "light");
  await page.getByTestId("add-tracks-input").setInputFiles({ name: "tone.wav", mimeType: "audio/wav", buffer: wav });
  await expect(page.getByRole("region", { name: "Adding tracks" }).getByText("Done", { exact: true })).toBeVisible({ timeout: 60_000 });
  bucket.close();
  return { kinds, body: uploaded[0] ?? Buffer.alloc(0) };
}

/** What the browser's own decoder makes of the uploaded bytes, in seconds. */
const lengthOf = (page: Page, body: Buffer) =>
  page.evaluate(async (bytes) => (await new OfflineAudioContext(1, 1, 44_100).decodeAudioData(new Uint8Array(bytes).buffer)).duration, [...body]);

for (const encoder of ["the browser's", "the bundled"]) {
  test(`a wav is uploaded as an m4a made with ${encoder} encoder`, async ({ page }) => {
    // Without the browser's encoder the WebAssembly one has to do it.
    if (encoder === "the bundled") await page.addInitScript(() => Reflect.deleteProperty(globalThis, "AudioEncoder"));
    const { kinds, body } = await addTone(page);
    expect(kinds).toEqual(["m4a"]);
    expect(body.subarray(4, 8).toString("latin1")).toBe("ftyp");
    expect(body.length).toBeLessThan(tone().length);
    const seconds = await lengthOf(page, body);
    expect(seconds).toBeGreaterThan(2.9);
    expect(seconds).toBeLessThan(3.2);
  });
}

test("the same file always makes the same bytes, so adding it again is recognised", async ({ page }) => {
  const first = await addTone(page);
  await page.waitForTimeout(1_100); // Long enough for a time stamp, if there were one, to differ.
  await page.unrouteAll();
  await signedIn(page);
  const second = await addTone(page);
  expect(second.body.equals(first.body)).toBe(true);
});

test("a 5.1 file keeps the sound of its centre channel", async ({ page }) => {
  const { body } = await addTone(page, tone(6, 2));
  const peak = await page.evaluate(async (bytes) => {
    const audio = await new OfflineAudioContext(2, 1, 44_100).decodeAudioData(new Uint8Array(bytes).buffer);
    return audio.getChannelData(0).reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  }, [...body]);
  expect(peak).toBeGreaterThan(0.05);
});

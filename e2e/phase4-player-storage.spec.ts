import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type * as SessionNs from "../app/features/player/model/playbackSession";
import { press } from "./press";

/** Stored audio is on another address than the app. The player must still get its sound, not silence. */

type SessionModule = typeof SessionNs;
const SESSION_URL = "/app/features/player/model/playbackSession.ts";

/** A minute of a loud square wave. */
function tone(): Buffer {
  const rate = 8_000;
  const bytes = rate * 60 * 2;
  const wav = Buffer.alloc(44 + bytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + bytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(bytes, 40);
  for (let i = 0; i < bytes / 2; i += 1) wav.writeInt16LE(i % 20 < 10 ? 16_000 : -16_000, 44 + i * 2);
  return wav;
}

let server: Server;
let address = "";

test.beforeAll(async () => {
  const file = tone();
  server = createServer((request, response) => {
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
    const start = range === null ? 0 : Number(range[1]);
    const end = range === null || range[2] === "" ? file.length - 1 : Math.min(Number(range[2]), file.length - 1);
    response.writeHead(range === null ? 200 : 206, {
      "access-control-allow-origin": "*",
      "accept-ranges": "bytes",
      "content-type": "audio/wav",
      "content-length": end - start + 1,
      ...(range === null ? {} : { "content-range": `bytes ${start}-${end}/${file.length}` }),
    });
    response.end(file.subarray(start, end + 1));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/tone.wav`;
});
test.afterAll(() => new Promise<void>((done) => server.close(() => done())));

test("a track from another address is heard", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(
    async ({ url, mediaUrl }) => {
      const mod = (await import(/* @vite-ignore */ url)) as SessionModule;
      const context = new AudioContext();
      const meter = context.createAnalyser();
      meter.connect(context.destination);
      // Everything the player sends out passes the meter.
      Object.defineProperty(context, "destination", { value: meter });
      const item = {
        channelId: "main", itemId: "a", trackId: "a", mediaUrl, startUtcMs: Date.now() - 500, durationMs: 55_000, cueInMs: 0,
        integratedLufs: null, truePeakDb: null, isJingle: false,
      };
      const session = new mod.PlaybackSession({
        channelId: "main",
        sources: { fetchServerTime: () => Promise.resolve(Date.now()), fetchTimeline: () => Promise.resolve([item]) },
        page: { onWake: () => () => undefined },
        elements: { A: new Audio(), B: new Audio() },
        context,
        timers: {
          setTimeout: (run, ms) => window.setTimeout(run, ms),
          clearTimeout: (id) => window.clearTimeout(id),
          setInterval: (run, ms) => window.setInterval(run, ms),
          clearInterval: (id) => window.clearInterval(id),
        },
        monoNow: () => performance.now(),
        random: () => Math.random(),
        canPreservePitch: true,
      });
      const samples = new Float32Array(meter.fftSize);
      const start = document.createElement("button");
      start.textContent = "Start test sound";
      start.addEventListener("click", () => session.play());
      document.body.appendChild(start);
      window.setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
        if (peak > 0.05) document.body.dataset.heard = "yes";
      }, 50);
    },
    { url: SESSION_URL, mediaUrl: address },
  );
  await press(page.getByRole("button", { name: "Start test sound" }));
  await expect(page.locator("body")).toHaveAttribute("data-heard", "yes", { timeout: 15_000 });
});

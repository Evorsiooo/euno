import { expect, test, type Page } from "@playwright/test";
import type * as DeckHostNs from "../app/features/player/model/deckHost";
import type * as ExactStartNs from "../app/features/player/model/exactStart";
import type * as PageNs from "./exactStartPage";
import type { Measured } from "./exactStartPage";

const DECK_HOST_URL = "/app/features/player/model/deckHost.ts";
const EXACT_START_URL = "/app/features/player/model/exactStart.ts";
const PAGE_URL = "/e2e/exactStartPage.ts";

/**
 * Plays one track with no lead-in through the real deck host and records what reaches the output. `lateMs` holds the
 * element's start back, as a slow device would.
 */
async function measure(page: Page, headMs: number, lateMs = 0): Promise<Measured> {
  await page.goto("/");
  await page.evaluate(() => window.addEventListener("click", () => ((window as unknown as { audio: AudioContext }).audio = new AudioContext()), { once: true }));
  await page.mouse.click(10, 10);
  return page.evaluate(
    async ({ hostUrl, exactUrl, pageUrl, head, late }) => {
      const hosts = (await import(/* @vite-ignore */ hostUrl)) as typeof DeckHostNs;
      const exact = (await import(/* @vite-ignore */ exactUrl)) as typeof ExactStartNs;
      const context = (window as unknown as { audio: AudioContext }).audio;
      await context.resume();
      const tools = (await import(/* @vite-ignore */ pageUrl)) as typeof PageNs;
      const rate = context.sampleRate;
      const blocks: PageNs.Block[] = [];
      const tap = await tools.tapOutput(context, blocks);
      const url = tools.rampUrl(rate);

      const tapped = new Proxy(context, {
        get: (target, key) => {
          if (key === "destination") return tap;
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === "function" ? (value.bind(target) as unknown) : value;
        },
      });
      let ready = false;
      const elements = { A: new Audio(), B: new Audio() };
      if (late > 0) {
        const play = elements.B.play.bind(elements.B);
        elements.B.play = () => new Promise<void>((r) => setTimeout(r, late)).then(play);
      }
      const host = new hosts.DeckHost({
        elements,
        context: tapped,
        timers: {
          setTimeout: (run, ms) => window.setTimeout(run, ms),
          clearTimeout: (id) => window.clearTimeout(id),
          setInterval: (run, ms) => window.setInterval(run, ms),
          clearInterval: (id) => window.clearInterval(id),
        },
        serverNowUtcMs: () => performance.now(),
        send: (build) => { if (build(0 as never).type === "deck_ready") ready = true; },
        random: () => 0.5,
        preRollMs: 400,
        rampStepMs: 50,
        canPreservePitch: true,
        exactStart: exact.exactStartParts(undefined, () => ({ exactStart: { headMs: head, maxKb: 1_024, toleranceMs: 30, swapMs: 30, checkMs: 100 } }), () => true),
      });
      const item = { mediaUrl: url, durationMs: 20_000, tempoRatio: 1 };
      host.execute({ type: "load_deck", deck: "B", generation: 1, item: item as never, startPositionMs: 0 as never, gain: 1 });
      while (!ready) await new Promise((r) => setTimeout(r, 20));
      await new Promise((r) => setTimeout(r, 500));
      const when = context.currentTime + 1.5;
      host.execute({ type: "schedule_transition", fromDeck: "A", toDeck: "B", toGeneration: 1, startsAtUtcMs: (performance.now() + 1_500) as never, fadeMs: 0, curve: "linear", fromGain: 0, toGain: 1, toStartPositionMs: 0 as never });
      await new Promise((r) => setTimeout(r, 9_000));
      host.close();

      return tools.analyse(blocks, rate, when);
    },
    { hostUrl: DECK_HOST_URL, exactUrl: EXACT_START_URL, pageUrl: PAGE_URL, head: headMs, late: lateMs },
  );
}

// These measure sound to the millisecond on whatever machine runs them, and a busy moment there shifts the start by a few.
// A real fault shows on every try, so a try or two more costs no coverage.
test.describe.configure({ retries: 2 });

function measurable(browserName: string): void {
  // The measurement needs an AudioWorklet tap; the timings are only checked in Chromium.
  test.skip(browserName !== "chromium", "measured in Chromium only");
}

test("a track with no lead-in starts on the audio clock and hands over to the element", async ({ page, browserName }) => {
  measurable(browserName);
  const byTimer = await measure(page, 0);
  const exact = await measure(page, 4_000);
  console.log("start by timer", byTimer, "\nexact start", exact);
  expect(Math.abs(exact.startMs)).toBeLessThan(5);
  // The element may have taken over in that time, which is allowed up to the tolerance.
  expect(exact.worstMs).toBeLessThan(40);
  // After the hand-over: no hole and never two copies at once. How far off the element ends is left loose for slow runners.
  expect(exact.gapMs).toBeLessThan(20);
  expect(exact.loudest).toBe(0);
  expect(Math.abs(exact.afterMs)).toBeLessThan(500);
});

test("a slow element is covered by the decoded head and brought into step while silent", async ({ page, browserName }) => {
  measurable(browserName);
  const byTimer = await measure(page, 0, 300);
  const exact = await measure(page, 4_000, 300);
  console.log("slow element, by timer", byTimer, "\nslow element, exact start", exact);
  expect(byTimer.startMs).toBeGreaterThan(250);
  expect(Math.abs(exact.startMs)).toBeLessThan(5);
  expect(exact.gapMs).toBeLessThan(20);
  expect(exact.loudest).toBe(0);
  // The element was 300 ms late; it was moved while silent.
  expect(Math.abs(exact.afterMs)).toBeLessThan(150);
});

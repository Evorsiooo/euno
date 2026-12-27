import { screenTimings } from "../../../entities/station/timings";

/**
 * The picture of a deck's track: how loud each short slice is, and how much of it is low, middle and high sound. Read
 * once in the DJ's browser from the same file the deck plays. Listeners never do this.
 */
export const SLICES_PER_SECOND = 50;
/** Decoding at a low rate keeps a long track small in memory, and is enough to draw it. */
const DECODE_HZ = 11_025;
const LOW_HZ = 250;
const HIGH_HZ = 2_500;
/** Seconds of sound worked through before the screen gets a turn. */
const SECONDS_PER_TURN = 20;
/** Tracks kept: the two on the decks and the two before them. */
const KEPT = 4;

export type Waveform = { readonly low: Uint8Array; readonly mid: Uint8Array; readonly high: Uint8Array };

/** The loudest point of each slice, split into three bands by two simple filters. `turn` lets the screen redraw. */
export async function bandSlices(samples: Float32Array, rate: number, turn: () => Promise<void> = async () => undefined): Promise<Waveform> {
  const size = Math.max(1, Math.round(rate / SLICES_PER_SECOND));
  const count = Math.ceil(samples.length / size);
  const [low, mid, high] = [new Uint8Array(count), new Uint8Array(count), new Uint8Array(count)];
  const step = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate);
  const [toLow, toHigh] = [step(LOW_HZ), step(HIGH_HZ)];
  let under = 0;
  let belowHigh = 0;
  const byte = (value: number) => Math.min(255, Math.round(value * 255));
  for (let slice = 0; slice < count; slice += 1) {
    let [a, b, c] = [0, 0, 0];
    for (let i = slice * size, end = Math.min(samples.length, i + size); i < end; i += 1) {
      const x = samples[i] ?? 0;
      under += toLow * (x - under);
      belowHigh += toHigh * (x - belowHigh);
      a = Math.max(a, Math.abs(under));
      b = Math.max(b, Math.abs(belowHigh - under));
      c = Math.max(c, Math.abs(x - belowHigh));
    }
    low[slice] = byte(a);
    mid[slice] = byte(b);
    high[slice] = byte(c);
    if (slice % (SLICES_PER_SECOND * SECONDS_PER_TURN) === 0) await turn();
  }
  return { low, mid, high };
}

async function read(url: string): Promise<Waveform | null> {
  const reply = await fetch(url, { mode: "cors", signal: AbortSignal.timeout(screenTimings().deskWaveformReadMs) });
  if (!reply.ok) return null;
  const file = await reply.arrayBuffer();
  const work = queue.then(() => draw(file));
  queue = work.catch(() => undefined);
  return work;
}

async function draw(file: ArrayBuffer): Promise<Waveform> {
  const context = new OfflineAudioContext(1, 1, DECODE_HZ);
  const audio = await context.decodeAudioData(file);
  const first = audio.getChannelData(0);
  const samples = audio.numberOfChannels > 1 ? first.map((x, i) => (x + (audio.getChannelData(1)[i] ?? 0)) / 2) : first;
  return bandSlices(samples, audio.sampleRate, () => new Promise((resolve) => setTimeout(resolve, 0)));
}

const known = new Map<string, Promise<Waveform | null>>();
/** Tracks download side by side and are decoded one at a time, so two long ones are never decoded in memory at once. */
let queue: Promise<unknown> = Promise.resolve();

/** The waveform of a file, or null when it cannot be had. Asked once per file. */
export function waveformOf(url: string): Promise<Waveform | null> {
  let found = known.get(url);
  if (found === undefined) {
    found = read(url).catch(() => null);
    known.set(url, found);
    for (const old of [...known.keys()].slice(0, -KEPT)) known.delete(old);
    // A file that could not be read is asked for again next time.
    void found.then((wave) => {
      if (wave === null) known.delete(url);
    });
  }
  return found;
}

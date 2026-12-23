/** Runs in the page (served by the dev server): the test file, the output tap and what is read from it. */

const SECONDS = 20;
/** A sample's value is its position in the file, in seconds, over this; a little above zero, so the first one counts. */
const SCALE = 40;
const FLOOR = 0.001;

export type Block = readonly [frame: number, samples: Float32Array | null];

export type Measured = {
  /** How long after the planned moment the first sound came out, in ms. */
  readonly startMs: number;
  /** Heard position against scheduled position, in ms: the worst over the first seconds, and once well after them. */
  readonly worstMs: number;
  readonly afterMs: number;
  /** The longest silence once the sound had started, in ms. */
  readonly gapMs: number;
  /** The loudest sample over the signal's own level: two copies at once would show here. */
  readonly loudest: number;
};

/** A slow upward ramp as a WAV file, so every sample says which position of the track it is. */
export function rampUrl(rate: number): string {
  const data = new DataView(new ArrayBuffer(44 + rate * SECONDS * 2));
  const put = (at: number, text: string): void => [...text].forEach((c, i) => data.setUint8(at + i, c.charCodeAt(0)));
  put(0, "RIFF"); data.setUint32(4, data.byteLength - 8, true); put(8, "WAVE"); put(12, "fmt ");
  data.setUint32(16, 16, true); data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, rate, true); data.setUint32(28, rate * 2, true); data.setUint16(32, 2, true); data.setUint16(34, 16, true);
  put(36, "data"); data.setUint32(40, rate * SECONDS * 2, true);
  for (let i = 0; i < rate * SECONDS; i += 1) data.setInt16(44 + i * 2, Math.round((FLOOR + i / rate / SCALE) * 32_767), true);
  return URL.createObjectURL(new Blob([data.buffer], { type: "audio/wav" }));
}

/** A node that passes what reaches it to `blocks`, one render block at a time. */
export async function tapOutput(context: AudioContext, blocks: Block[]): Promise<AudioWorkletNode> {
  const worklet = `registerProcessor("tap", class extends AudioWorkletProcessor {
    process(inputs) { this.port.postMessage([currentFrame, inputs[0][0] ? inputs[0][0].slice() : null]); return true; }
  });`;
  await context.audioWorklet.addModule(URL.createObjectURL(new Blob([worklet], { type: "text/javascript" })));
  const tap = new AudioWorkletNode(context, "tap", { channelCount: 1, channelCountMode: "explicit" });
  tap.connect(context.destination);
  tap.port.onmessage = (event) => blocks.push(event.data as Block);
  return tap;
}

/** What was heard, against a track that was to start at `when` on the audio clock. */
export function analyse(blocks: readonly Block[], rate: number, when: number): Measured {
  let first: number | null = null;
  let worst = 0;
  let after = 0;
  let silent = 0;
  let gap = 0;
  let loudest = 0;
  const sample = (at: number, value: number): void => {
    if (Math.abs(value) < FLOOR / 2) {
      if (first !== null) gap = Math.max(gap, (silent += 1));
      return;
    }
    silent = 0;
    first ??= at;
    const off = (value - FLOOR) * SCALE - at;
    loudest = Math.max(loudest, value - (FLOOR + (at + 0.5) / SCALE));
    if (at > 0.01 && at < 3.5) worst = Math.max(worst, Math.abs(off));
    if (at > 6 && at < 6.01) after = off;
  };
  for (const [frame, block] of blocks) {
    for (let i = 0; i < 128; i += 1) sample((frame + i) / rate - when, block?.[i] ?? 0);
  }
  return { startMs: (first ?? 99) * 1_000, worstMs: worst * 1_000, afterMs: after * 1_000, gapMs: (gap / rate) * 1_000, loudest };
}

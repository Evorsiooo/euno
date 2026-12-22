import { toStereo } from "./stereo";
import type { Decoder } from "./types";

/**
 * Decodes with the browser's own decoder on the main thread. `decodeAudioData` belongs to the page's audio context, which workers
 * do not have (INFERRED from the Web Audio API; check against a real browser run). The decoder resamples to the context's rate, so
 * results do not depend on the file's own rate. Surround is mixed down to stereo first; a mono file is one channel.
 */
export const decodeInBrowser: Decoder = async (bytes, sampleRate) => {
  const context = new OfflineAudioContext(1, 1, sampleRate);
  const buffer = await toStereo(await context.decodeAudioData(bytes));
  const count = Math.min(2, buffer.numberOfChannels);
  const channels = Array.from({ length: count }, (_, index) => buffer.getChannelData(index).slice());
  return { sampleRate: buffer.sampleRate, channels };
};

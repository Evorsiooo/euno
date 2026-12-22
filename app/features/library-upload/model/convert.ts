import { PrepareError } from "./prepare";

export interface ConvertSettings {
  readonly decodeSampleRate: number;
  readonly convertBitrateKbps: number;
}

export interface Converted {
  readonly body: Blob;
  /** The source file's own tags; empty text where it has none. */
  readonly tags: { readonly title: string; readonly artist: string; readonly album: string };
  /** The source file's front cover (or its first picture). */
  readonly cover: Blob | null;
}

/** Makes an m4a (AAC) from an audio file the browser can decode. Rejects with `PrepareError`. */
export type Convert = (file: Blob) => Promise<Converted>;

/**
 * AAC here carries at most two channels. The browser mixes surround down to stereo, so the centre channel is kept; for
 * layouts it has no mix for, only the first two channels remain.
 */
async function toStereo(source: AudioBuffer): Promise<AudioBuffer> {
  if (source.numberOfChannels <= 2) return source;
  const mix = new OfflineAudioContext(2, source.length, source.sampleRate);
  const player = mix.createBufferSource();
  player.buffer = source;
  player.connect(mix.destination);
  player.start();
  return mix.startRendering();
}

/** The source file's tags and front cover. They are a nicety: a file whose tags cannot be read is still converted. */
async function sourceMetadata(file: Blob): Promise<Pick<Converted, "tags" | "cover">> {
  const { ALL_FORMATS, BlobSource, Input } = await import("mediabunny");
  const found = await new Input({ formats: ALL_FORMATS, source: new BlobSource(file) }).getMetadataTags().catch(() => null);
  const { title = "", artist = "", album = "", images = [] } = found ?? {};
  const image = images.find((entry) => entry.kind === "coverFront") ?? images[0];
  const cover = image === undefined ? null : new Blob([new Uint8Array(image.data)], { type: image.mimeType });
  return { tags: { title, artist, album }, cover };
}

async function encodeAac(audio: AudioBuffer, bitrate: number): Promise<ArrayBuffer> {
  const { AudioBufferSource, BufferTarget, canEncodeAudio, Mp4OutputFormat, Output } = await import("mediabunny");
  if (!(await canEncodeAudio("aac", { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate, bitrate }))) {
    (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  }
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const source = new AudioBufferSource({ codec: "aac", bitrate });
  output.addAudioTrack(source);
  // A fixed date: the same file must always make the same bytes, so adding it again is recognised (no second copy).
  output.setMetadataTags({ creationTime: new Date(0) });
  await output.start();
  await source.add(audio);
  await output.finalize();
  if (output.target.buffer === null) throw new PrepareError("unreadable");
  return output.target.buffer;
}

/**
 * Decodes with the browser's own decoder and encodes with its AAC encoder, or with the bundled WebAssembly one where the
 * browser has none (ADR 0002). The libraries are loaded only when a file needs converting.
 */
export async function convertToM4a(file: Blob, settings: ConvertSettings): Promise<Converted> {
  try {
    const context = new OfflineAudioContext(2, 1, settings.decodeSampleRate);
    const audio = await toStereo(await context.decodeAudioData(await file.arrayBuffer()));
    const bytes = await encodeAac(audio, settings.convertBitrateKbps * 1_000);
    return { body: new Blob([bytes], { type: "audio/mp4" }), ...(await sourceMetadata(file)) };
  } catch {
    throw new PrepareError("unreadable");
  }
}

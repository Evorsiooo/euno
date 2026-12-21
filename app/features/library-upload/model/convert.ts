import { PrepareError } from "./prepare";

export interface ConvertSettings {
  readonly decodeSampleRate: number;
  readonly convertBitrateKbps: number;
}

export interface Converted {
  readonly body: Blob;
  /** The source file's own tags; empty text where it has none. */
  readonly tags: { readonly title: string; readonly artist: string; readonly album: string };
}

/** Makes an m4a (AAC) from an audio file the browser can decode. Rejects with `PrepareError`. */
export type Convert = (file: Blob) => Promise<Converted>;

/** AAC here carries at most two channels: a file with more keeps its first two, like the analysis does. */
function firstTwoChannels(context: OfflineAudioContext, source: AudioBuffer): AudioBuffer {
  if (source.numberOfChannels <= 2) return source;
  const stereo = context.createBuffer(2, source.length, source.sampleRate);
  for (const channel of [0, 1]) stereo.copyToChannel(source.getChannelData(channel), channel);
  return stereo;
}

/**
 * Decodes with the browser's own decoder and encodes with its AAC encoder, or with the bundled WebAssembly one where the
 * browser has none (ADR 0002). The libraries are loaded only when a file needs converting.
 */
export async function convertToM4a(file: Blob, settings: ConvertSettings): Promise<Converted> {
  try {
    const { ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, canEncodeAudio, Input, Mp4OutputFormat, Output } = await import("mediabunny");
    const bitrate = settings.convertBitrateKbps * 1_000;
    const context = new OfflineAudioContext(2, 1, settings.decodeSampleRate);
    const audio = firstTwoChannels(context, await context.decodeAudioData(await file.arrayBuffer()));
    if (!(await canEncodeAudio("aac", { numberOfChannels: audio.numberOfChannels, sampleRate: audio.sampleRate, bitrate }))) {
      (await import("@mediabunny/aac-encoder")).registerAacEncoder();
    }
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const source = new AudioBufferSource({ codec: "aac", bitrate });
    output.addAudioTrack(source);
    await output.start();
    await source.add(audio);
    await output.finalize();
    const bytes = output.target.buffer;
    if (bytes === null) throw new PrepareError("unreadable");
    // Tags are a nicety: a file whose tags cannot be read is still converted.
    const tags = await new Input({ formats: ALL_FORMATS, source: new BlobSource(file) }).getMetadataTags().catch(() => null);
    return { body: new Blob([bytes], { type: "audio/mp4" }), tags: { title: tags?.title ?? "", artist: tags?.artist ?? "", album: tags?.album ?? "" } };
  } catch {
    throw new PrepareError("unreadable");
  }
}

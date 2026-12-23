import type { AudioContextLike, SoundSource } from "./audioParts";

/** One-off sounds decoded whole and played into `into`, over whatever else is playing. */
export class Jingles {
  private readonly playing = new Set<SoundSource>();
  /** Grows when they are stopped, so one still being decoded does not start afterwards. */
  private run = 0;

  constructor(
    private readonly context: AudioContextLike,
    private readonly into: unknown,
  ) {}

  /** Resolves when it has finished or been stopped, or at once when it cannot be played. */
  async play(data: ArrayBuffer): Promise<void> {
    const { context } = this;
    if (context.state !== "running" || context.decodeAudioData === undefined || context.createBufferSource === undefined) return;
    const run = this.run;
    try {
      const source = context.createBufferSource() as SoundSource;
      source.buffer = await context.decodeAudioData(data);
      if (run !== this.run) return;
      source.connect(this.into);
      this.playing.add(source);
      await new Promise<void>((resolve) => {
        source.onended = () => {
          this.playing.delete(source);
          resolve();
        };
        source.start();
      });
    } catch {
      // Not a sound this browser can read: the music goes on.
    }
  }

  stop(): void {
    this.run += 1;
    for (const source of this.playing) source.stop();
  }
}

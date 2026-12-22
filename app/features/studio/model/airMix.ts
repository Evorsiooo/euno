/**
 * What the DJ's voice sends: the microphone and the jingle pads mixed in the browser, so a pad is heard in time with
 * the talking. Muting the microphone leaves the pads audible. Where the browser will not run the mix, the microphone
 * is sent as it is and pads are heard by the DJ only.
 */
export type PadSound = { readonly durationMs: number; readonly ended: Promise<void>; stop(): void };

export function createAirMix(makeContext: () => AudioContext = () => new AudioContext()) {
  let context: AudioContext | null = null;
  let air: { mic: GainNode; source: AudioNode; out: MediaStreamAudioDestinationNode } | null = null;
  const playing = new Set<AudioBufferSourceNode>();

  /** Call from a press, before anything is awaited: browsers start audio only then. */
  const prime = (): void => {
    try {
      context ??= makeContext();
      void context.resume().catch(() => undefined);
    } catch {
      context = null;
    }
  };

  const close = (): void => {
    for (const source of playing) source.stop();
    playing.clear();
    if (air === null) return;
    air.source.disconnect();
    air.out.stream.getTracks().forEach((track) => track.stop());
    air = null;
  };

  return {
    prime,
    close,
    /** The track to send for this microphone. */
    open(track: MediaStreamTrack): MediaStreamTrack {
      close();
      if (context?.state !== "running") return track;
      try {
        const source = context.createMediaStreamSource(new MediaStream([track]));
        const mic = context.createGain();
        const out = context.createMediaStreamDestination();
        source.connect(mic).connect(out);
        air = { mic, source, out };
        return out.stream.getAudioTracks()[0] ?? track;
      } catch {
        return track;
      }
    },
    /** False when there is no mix, so the caller mutes the track itself. */
    setMuted(muted: boolean): boolean {
      if (air === null) return false;
      air.mic.gain.value = muted ? 0 : 1;
      return true;
    },
    /** Plays one sound to the DJ and, while there is a mix, to listeners. Null when the file cannot be played. */
    async play(data: ArrayBuffer): Promise<PadSound | null> {
      prime();
      if (context === null) return null;
      try {
        const buffer = await context.decodeAudioData(data.slice(0));
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        if (air !== null) source.connect(air.out);
        const ended = new Promise<void>((resolve) => {
          source.onended = () => {
            playing.delete(source);
            source.disconnect();
            resolve();
          };
        });
        playing.add(source);
        source.start();
        return { durationMs: buffer.duration * 1_000, ended, stop: () => source.stop() };
      } catch {
        return null;
      }
    },
  };
}

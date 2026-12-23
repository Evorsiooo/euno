import { screenTimings } from "../../../entities/station/timings";
import { followOutput } from "../../../entities/output/output";
/**
 * What the DJ's voice sends: the microphone and the jingle pads mixed in the browser, so a pad is heard in time with
 * the talking. Muting the microphone leaves the pads audible. A second copy of the mix is kept for the replay, where the
 * microphone is let through only while listeners can hear it. Where the browser will not run the mix, the microphone
 * is sent as it is and pads are heard by the DJ only. The others in the room (co-hosts) go into the replay copy only,
 * while the DJ can be heard; the room itself already carries them to listeners.
 */
export type PadSound = { readonly durationMs: number; readonly ended: Promise<void>; stop(): void };

/** How speech is evened out before it goes on air. The browser adds the gain back itself (Web Audio, "makeup gain"). */
export type Leveller = { readonly thresholdDb: number; readonly kneeDb: number; readonly ratio: number; readonly attackMs: number; readonly releaseMs: number };

/** `from`, followed by the compressor when there is one. A browser that will not make it sends the voice as it is. */
function levelled(context: AudioContext, from: AudioNode, leveller: Leveller | null): AudioNode {
  if (leveller === null) return from;
  try {
    const node = context.createDynamicsCompressor();
    node.threshold.value = leveller.thresholdDb;
    node.knee.value = leveller.kneeDb;
    node.ratio.value = leveller.ratio;
    node.attack.value = leveller.attackMs / 1_000;
    node.release.value = leveller.releaseMs / 1_000;
    from.connect(node);
    return node;
  } catch {
    return from;
  }
}

/** The longest hold the admin's setting allows. */
const MAX_HOLD_SECONDS = 60;

/**
 * The way from `from` to each of `to`, with a hold that can be changed. A change starts an empty delay line, so
 * nothing already sent, and nothing said while muted, can come out a second time.
 */
function holdable(context: AudioContext, from: AudioNode, to: readonly AudioNode[]): (seconds: number) => void {
  let line: DelayNode | null = null;
  let held = -1;
  const hold = (seconds: number): void => {
    if (seconds === held) return;
    held = seconds;
    from.disconnect();
    line?.disconnect();
    line = null;
    if (seconds > 0) {
      try {
        line = context.createDelay(MAX_HOLD_SECONDS);
        line.delayTime.value = seconds;
        from.connect(line);
      } catch {
        // A browser that will not make one sends the voice on time.
        line = null;
      }
    }
    for (const node of to) (line ?? from).connect(node);
  };
  return hold;
}

export function createAirMix(makeContext: () => AudioContext = () => new AudioContext()) {
  let context: AudioContext | null = null;
  let air: { hold: (seconds: number) => void; pads: AudioNode; mic: GainNode; source: AudioNode; out: MediaStreamAudioDestinationNode; heard: GainNode; record: MediaStreamAudioDestinationNode } | null = null;
  let heard = false;
  /** How long the microphone is held back, in seconds: listeners run that far behind the DJ's desk. */
  let holdSeconds = 0;
  const playing = new Set<AudioBufferSourceNode>();
  /** Each other voice and, while there is a mix, its way into the replay copy. */
  const others = new Map<MediaStreamTrack, AudioNode | null>();
  const keep = (track: MediaStreamTrack): AudioNode | null => {
    if (context === null || air === null) return null;
    try {
      const node = context.createMediaStreamSource(new MediaStream([track]));
      node.connect(air.heard);
      return node;
    } catch {
      return null;
    }
  };

  /** Call from a press, before anything is awaited: browsers start audio only then. Settles once audio runs, or soon after. */
  const prime = (): Promise<void> => {
    try {
      if (context === null) {
        context = makeContext();
        const made = context;
        // The pads the DJ hears follow the chosen output.
        followOutput(made);
        // A phone call or a locked screen can stop audio mid-show; the voice runs through it, so start it again.
        made.addEventListener?.("statechange", () => {
          if (air !== null && made.state !== "running") void made.resume().catch(() => undefined);
        });
      }
      // A browser that wants a press may leave the answer pending for good.
      return Promise.race([context.resume().catch(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, screenTimings().audioResumeWaitMs))]);
    } catch {
      context = null;
      return Promise.resolve();
    }
  };

  const close = (): void => {
    for (const source of playing) source.stop();
    playing.clear();
    if (air === null) return;
    air.source.disconnect();
    for (const [track, node] of others) {
      node?.disconnect();
      others.set(track, null);
    }
    air.out.stream.getTracks().forEach((track) => track.stop());
    air.record.stream.getTracks().forEach((track) => track.stop());
    air = null;
  };

  return {
    prime,
    close,
    /** Whether pads go out with the voice. */
    mixed: (): boolean => air !== null,
    /** The track to send for this microphone. */
    open(track: MediaStreamTrack, leveller: Leveller | null = null): MediaStreamTrack {
      close();
      if (context?.state !== "running") return track;
      try {
        const source = context.createMediaStreamSource(new MediaStream([track]));
        // Muting comes before the hold: what is said while muted never enters it.
        const mic = context.createGain();
        const out = context.createMediaStreamDestination();
        const gate = context.createGain();
        gate.gain.value = heard ? 1 : 0;
        const record = context.createMediaStreamDestination();
        levelled(context, source, leveller).connect(mic);
        const holdVoice = holdable(context, mic, [out, gate]);
        holdVoice(holdSeconds);
        gate.connect(record);
        // Pads are held back as the voice is, so they land where the DJ put them for listeners too.
        const pads = context.createGain();
        const holdPads = holdable(context, pads, [out, record]);
        holdPads(holdSeconds);
        const hold = (seconds: number): void => {
          holdVoice(seconds);
          holdPads(seconds);
        };
        air = { hold, pads, mic, source, out, heard: gate, record };
        for (const track of others.keys()) others.set(track, keep(track));
        return out.stream.getAudioTracks()[0] ?? track;
      } catch {
        return track;
      }
    },
    /** Holds the microphone back by this long, so talk reaches listeners in step with the desk. */
    delay(seconds: number): void {
      holdSeconds = Math.min(MAX_HOLD_SECONDS, Math.max(0, seconds));
      air?.hold(holdSeconds);
    },
    /** Somebody else in the room, for the replay. Call the answer when they are gone. */
    hear(track: MediaStreamTrack): () => void {
      others.set(track, keep(track));
      return () => {
        others.get(track)?.disconnect();
        others.delete(track);
      };
    },
    recordTrack: (): MediaStreamTrack | null => air?.record.stream.getAudioTracks()[0] ?? null,
    /** Whether listeners can hear the microphone now; only then is it kept for the replay. */
    setHeard(next: boolean): void {
      heard = next;
      if (air !== null) air.heard.gain.value = next ? 1 : 0;
    },
    /** False when there is no mix, so the caller mutes the track itself. */
    setMuted(muted: boolean): boolean {
      if (air === null) return false;
      air.mic.gain.value = muted ? 0 : 1;
      return true;
    },
    /** Plays one sound to the DJ and, while there is a mix, to listeners. Null when the file cannot be played. */
    async play(data: ArrayBuffer): Promise<PadSound | null> {
      await prime();
      if (context === null) return null;
      try {
        const buffer = await context.decodeAudioData(data.slice(0));
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        if (air !== null) source.connect(air.pads);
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

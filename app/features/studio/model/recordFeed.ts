/**
 * The track kept for the replay. The DJ's speech is in it only while listeners can hear it: live voice connected, not
 * paused, and the microphone not muted. Jingle pads are always in it, since listeners hear those either way.
 */
export type RecordMix = {
  /** The mix made for the recording, or null when this browser makes none. */
  recordTrack(): MediaStreamTrack | null;
  setHeard(heard: boolean): void;
};

export function createRecordFeed(mix: RecordMix, voiceHeard: () => boolean) {
  /** A copy of the microphone, used only without a mix: pads are not in it, and it is silenced as a whole. */
  let copy: MediaStreamTrack | null = null;
  let muted = false;
  const apply = () => {
    const heard = voiceHeard();
    mix.setHeard(heard);
    if (copy !== null) copy.enabled = heard && !muted;
  };
  return {
    apply,
    /** Call once the mix is open. Gives the track to record. */
    open(microphone: MediaStreamTrack): MediaStreamTrack {
      muted = false;
      const mixed = mix.recordTrack();
      copy = mixed === null ? microphone.clone() : null;
      apply();
      return mixed ?? copy!;
    },
    setMuted(next: boolean) {
      muted = next;
      apply();
    },
    close() {
      copy?.stop();
      copy = null;
    },
  };
}

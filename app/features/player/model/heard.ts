import { trackInfoFor, useDeskTrack, usePlayerSnapshot, type TrackInfo } from "./runtime";

/**
 * The track this page's player is playing. `null` when it is not playing (what it last had may be in the past) and when
 * unknown, so whoever asks falls back on its own read.
 */
export function useHeardTrack(): TrackInfo | null {
  const { wantsPlay, current } = usePlayerSnapshot();
  const desk = useDeskTrack();
  return wantsPlay ? (desk ?? trackInfoFor(current)) : null;
}

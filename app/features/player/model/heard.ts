import { trackInfoFor, useDeskTrack, usePlayerPreview, usePlayerSnapshot, type TrackInfo } from "./runtime";

/**
 * The track this page's player knows is on: what it is playing, or what is on air before anyone pressed Play. `null` after a
 * Pause (what was heard is by then in the past) and when unknown, so whoever asks falls back on its own read.
 */
export function useHeardTrack(): TrackInfo | null {
  const { status, wantsPlay, current } = usePlayerSnapshot();
  const desk = useDeskTrack();
  const preview = usePlayerPreview();
  if (wantsPlay) return desk ?? trackInfoFor(current);
  return status === "idle" && current === null ? preview : null;
}

import { followOutput, onOutputLost, type Sink } from "../../../entities/output/output";
import type { PlaybackSession } from "./playbackSession";

/** The player follows the chosen output, and pauses when the one it plays to is taken away (headphones pulled out). */
export function followPlayerOutput(context: Sink, created: PlaybackSession): () => void {
  const forget = followOutput(context);
  const stopWatching = onOutputLost(() => {
    if (created.getSnapshot().wantsPlay) created.pause();
  });
  return () => {
    forget();
    stopWatching();
  };
}

import { togglePlayback, useListenerActivity, useStationPlayer } from "../../features/player/model/controls";
import { setPlayerDuck, currentSession, playerChannelId, usePlayerAvailable, usePlayerSnapshot, usePlayerVolume } from "../../features/player/model/runtime";
import { showsPause } from "../../features/player/model/wording";
import { VoiceLine } from "../../features/player/ui/player-bar";
import { loadListenerDriver } from "../../features/voice-listener/model/drivers";
import { useShowFollow } from "../../features/player/model/showFollow";
import { useListenerVoice } from "../../features/voice-listener/model/useListenerVoice";
import { Button, IconButton } from "../../shared/ui/button";

/**
 * The Play control of the embedded player: the same engine and live voice as the station's own page. The idle question
 * is one button in the row, not a dialog, because the frame may be only a line high.
 */
export function EmbedPlay() {
  useStationPlayer();
  useListenerActivity();
  const snap = usePlayerSnapshot();
  const available = usePlayerAvailable();
  const volume = usePlayerVolume();
  const voice = useListenerVoice(playerChannelId(), snap.wantsPlay, loadListenerDriver, volume / 100, setPlayerDuck);
  useShowFollow(voice.showLive, playerChannelId(), voice);
  const pause = showsPause(snap.status, snap.wantsPlay);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <IconButton
        label={pause ? "Pause" : "Play"}
        icon={pause ? "pause" : "play"}
        variant="primary"
        size="primary"
        disabled={!available && !snap.wantsPlay}
        onClick={() => {
          voice.resume();
          togglePlayback(snap.status, snap.wantsPlay);
        }}
      />
      {/* The region is always there, so a screen reader is told when the question appears. */}
      <span aria-live="polite">
        {snap.idlePrompt ? (
          <>
            <span className="sr-only">Are you still listening?</span>
            <Button variant="secondary" onClick={() => currentSession()?.confirmListening()}>
              Still listening
            </Button>
          </>
        ) : null}
      </span>
      <VoiceLine voice={voice} className="" />
    </div>
  );
}

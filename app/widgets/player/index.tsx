/**
 * The persistent player as a widget, so the Public shell (which may not import features) can place it in the
 * `player.bar` slot. It sits outside the part of the page that changes, so it keeps playing between screens.
 * It is also where the player meets the live voice: the two features do not know each other.
 */
import { useEffect, useRef } from "react";
import { useOnCall } from "../../entities/voice/onCall";
import { useSession } from "../../features/account/model/sessionStore";
import { useStationPlayer } from "../../features/player/model/controls";
import { useFullLook } from "../../features/player/model/look";
import { attachMediaSession } from "../../features/player/model/mediaSession";
import { currentSession, ensureSession, playerDuck, playerChannelId, shareTabs, useDeskTrack, usePlayerSnapshot, usePlayerVolume } from "../../features/player/model/runtime";
import { useShowFollow, type HeardVoice } from "../../features/player/model/showFollow";
import { PlayerBar as Bar } from "../../features/player/ui/player-bar";
import { replayPlayer, useReplayPlayer } from "../../features/replays/model/replayPlayer";
import { ReplayBar } from "../../features/replays/ui/replay-bar";
import { titleOf } from "../../features/replays/ui/words";
import { loadListenerDriver } from "../../features/voice-listener/model/drivers";
import { useListenerVoice } from "../../features/voice-listener/model/useListenerVoice";
import { ModuleSlot, useModuleListening } from "../module-slot";

/** Closes the replay and plays the station. Call from a press. */
export function backToLive(): void {
  replayPlayer.close();
  ensureSession()?.play();
}

/** A replay keeps to one playing tab like the station does, and the system's media controls drive it. */
function useReplayLikeThePlayer(): void {
  const { show, playing } = useReplayPlayer();
  useEffect(
    () =>
      shareTabs({
        subscribe: replayPlayer.subscribe,
        getSnapshot: () => ({ wantsPlay: replayPlayer.state().playing }),
        setFade: (share) => replayPlayer.setFade(share),
        yieldPlayback: replayPlayer.pause,
      }),
    [],
  );
  const media = useRef<ReturnType<typeof attachMediaSession> | null>(null);
  useEffect(() => {
    if (show === null) return;
    const attached = attachMediaSession(navigator, (init) => new MediaMetadata(init), {
      play: () => replayPlayer.play(show),
      pause: replayPlayer.pause,
    });
    attached.show({ title: titleOf(show), artist: "", album: "Replay", artworkUrl: null });
    media.current = attached;
    return () => {
      media.current = null;
      attached.detach();
    };
  }, [show]);
  useEffect(() => media.current?.setPlaying(playing), [show, playing]);
}

export function PlayerBar({ onNavigate }: { onNavigate: (path: string) => void }) {
  useStationPlayer();
  const { wantsPlay, status, current } = usePlayerSnapshot();
  useModuleListening(wantsPlay, status === "playing" || status === "crossfading");
  // The track heard now, which is the DJ's own while their decks are on air.
  const desk = useDeskTrack();
  // A station jingle is not something to like or report.
  const trackId = desk === null ? (current === null || current.isJingle ? null : current.trackId) : (desk.trackId ?? null);
  // How far into the song the station is. The DJ's own decks have no such clock here.
  const full = useFullLook();
  const follow =
    full && desk === null && current !== null
      ? () => {
          const now = currentSession()?.serverNow() ?? null;
          return now === null ? null : Math.max(0, now - current.startUtcMs);
        }
      : undefined;
  const volume = usePlayerVolume();
  // Voice runs only while the listener is playing and a DJ is live, so nobody else uses the voice allowance.
  // While a DJ is live their skips and queue changes reach this player within seconds.
  const heard = useRef<HeardVoice | null>(null);
  const live = useShowFollow(wantsPlay, playerChannelId(), heard);
  // While this listener is on a call, the call itself carries the voices.
  const onCall = useOnCall();
  const voice = useListenerVoice(playerChannelId(), live && !onCall, loadListenerDriver, volume / 100, playerDuck);
  heard.current = voice;
  // A replay and the live station are never heard together: starting a replay stops the station.
  const replay = useReplayPlayer();
  useEffect(() => {
    if (replay.playing) currentSession()?.pause();
  }, [replay.playing]);
  // And the station started from anywhere else (Home, the system media keys) takes the replay out.
  useEffect(() => {
    if (wantsPlay && replayPlayer.state().show !== null) replayPlayer.close();
  }, [wantsPlay]);
  useReplayLikeThePlayer();
  // Studio and Admin have no Player bar, so a replay does not keep sounding where it cannot be stopped.
  useEffect(() => () => replayPlayer.pause(), []);
  useEffect(() => replayPlayer.setVolume(volume / 100), [volume]);
  // Asked only of a browser that signed in before, so a visitor's page makes no extra request.
  const session = useSession({ onlyIfHinted: true });
  if (replay.show !== null) return <ReplayBar onBackToLive={backToLive} onOpen={onNavigate} />;
  return <Bar below={<ModuleSlot id="player.belowControls" trackId={trackId} positionMs={follow} fullQuality={full} />} voice={voice} live={live} isAdmin={session.status === "signed-in" && session.role === "admin"} />;
}

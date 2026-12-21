import { useEffect, useRef } from "react";
import type { PlaybackStatus } from "../../../../core";
import { useStation } from "../../../entities/station/station";
import { setMusicAudioSession } from "./mediaSession";
import { currentSession, ensureSession } from "./runtime";
import { connectStationPlayer } from "./station";
import { showsPause } from "./wording";

/** The one press of the main button: Play, or Pause while sound is wanted. */
export function togglePlayback(status: PlaybackStatus, wantsPlay: boolean): void {
  const session = ensureSession();
  if (session === null) return;
  setMusicAudioSession(navigator);
  if (showsPause(status, wantsPlay)) session.pause();
  else session.play();
}

/** A press or a key is a sign the listener is there, for the "Are you still listening?" clock. */
export function useListenerActivity(): void {
  useEffect(() => {
    const seen = (): void => currentSession()?.noteActivity();
    window.addEventListener("pointerdown", seen);
    window.addEventListener("keydown", seen);
    return () => {
      window.removeEventListener("pointerdown", seen);
      window.removeEventListener("keydown", seen);
    };
  }, []);
}

/** Connects the player to the station's reads for as long as a player is on the page. */
export function useStationPlayer(): void {
  const { requestTimeoutSeconds } = useStation();
  const limit = useRef(requestTimeoutSeconds);
  useEffect(() => {
    limit.current = requestTimeoutSeconds;
  }, [requestTimeoutSeconds]);
  useEffect(() => connectStationPlayer({ requestTimeoutSeconds: () => limit.current }), []);
}

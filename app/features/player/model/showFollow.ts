import { useEffect, useState } from "react";
import { timedFetch } from "../../../entities/session/timedFetch";
import { followDesk, followShow as follow, playPad, type ShowFollowOptions as CoreOptions } from "./followShow";
import { currentSession, playerConfigured, playerDuck, setDeskTrack } from "./runtime";
import { longestOffAirWaitMs } from "./station";

export type { PadPress } from "./followShow";
export type ShowFollowOptions = Omit<CoreOptions, "fetch"> & { readonly fetch?: typeof fetch };

const timed: typeof fetch = (input, init) => timedFetch(input as string, init);

/** The shared show follower, asking with the station's time limit unless told otherwise. */
export const followShow = (options: ShowFollowOptions): (() => void) => follow({ ...options, fetch: options.fetch ?? timed });

/** What the player knows of the listener's voice. */
export type HeardVoice = { readonly status: string; readonly isBlocked: () => boolean; readonly musicUnderPad: () => number };

/**
 * `followShow` for the player, while the listener is `listening`. Says whether a DJ is live, so the live voice is
 * asked for only then. A listener hearing the voice already has the pads the DJ sent that way.
 */
export function useShowFollow(listening: boolean, channelId: string, voice: { readonly current: HeardVoice | null }): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const desk = followDesk({
      session: currentSession,
      context: playerDuck.context,
      onTrack: (track, trackId) => setDeskTrack(track === null ? null : { title: track.title, artist: track.artist, album: "", coverUrl: null, trackId }),
    });
    const stop = followShow({
      channelId,
      onLive: setLive,
      onAnswer: desk.heard,
      offAirLongestMs: () => (playerConfigured() ? null : longestOffAirWaitMs()),
      refresh: () => currentSession()?.refreshTimeline(),
      onPad: (pad) => {
        const heard = voice.current;
        if (heard !== null && pad.onVoice && heard.status === "live" && !heard.isBlocked()) return;
        // Over the desk a pad waits as long as the desk does, so it lands where the DJ put it.
        setTimeout(() => void playPad(currentSession, pad.url, heard?.musicUnderPad() ?? 1, timed), desk.waitMs(pad.sentAtUtcMs ?? 0));
      },
    });
    return () => {
      stop();
      desk.stop();
      setLive(false);
    };
  }, [listening, channelId, voice]);
  return listening && live;
}

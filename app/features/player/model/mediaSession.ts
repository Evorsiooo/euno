/** What the lock screen and the system media keys show. The text comes from the station's now-playing read. */
export type MediaInfo = {
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly artworkUrl: string | null;
};

/** The parts of `navigator` this file uses. Each can be missing: older browsers have neither. */
export type MediaNavigator = {
  readonly mediaSession?: {
    metadata: unknown;
    playbackState: "none" | "paused" | "playing";
    setActionHandler(action: string, handler: (() => void) | null): void;
  };
  readonly audioSession?: { type: string };
};

export type MediaMetadataFactory = (init: {
  title: string;
  artist: string;
  album: string;
  artwork: readonly { src: string }[];
}) => unknown;

/**
 * Connects the player to the system's media controls (lock screen, headphone buttons, notification shade).
 * A live station has no seeking, so only Play and Pause are offered; every seek, skip and previous handler is cleared,
 * so the system does not show buttons that do nothing. Returns the way to undo it.
 * Where the browser has no Media Session, nothing happens.
 */
export function attachMediaSession(
  nav: MediaNavigator,
  makeMetadata: MediaMetadataFactory,
  controls: { readonly play: () => void; readonly pause: () => void },
): {
  readonly show: (info: MediaInfo | null) => void;
  readonly setPlaying: (playing: boolean) => void;
  readonly detach: () => void;
} {
  const session = nav.mediaSession;
  if (session === undefined) {
    return { show: () => undefined, setPlaying: () => undefined, detach: () => undefined };
  }
  session.setActionHandler("play", controls.play);
  session.setActionHandler("pause", controls.pause);
  for (const action of ["seekbackward", "seekforward", "seekto", "previoustrack", "nexttrack"]) {
    try {
      session.setActionHandler(action, null);
    } catch {
      // A browser may not know an action name; that is fine.
    }
  }
  return {
    show: (info) => {
      session.metadata =
        info === null
          ? null
          : makeMetadata({
              title: info.title,
              artist: info.artist,
              album: info.album,
              artwork: info.artworkUrl === null ? [] : [{ src: info.artworkUrl }],
            });
    },
    setPlaying: (playing) => {
      session.playbackState = playing ? "playing" : "paused";
    },
    detach: () => {
      session.setActionHandler("play", null);
      session.setActionHandler("pause", null);
      session.metadata = null;
      session.playbackState = "none";
    },
  };
}

/**
 * Asks the system to treat the page as music ("playback"), so it keeps playing with the phone's silent switch on
 * where the browser supports this (the Audio Session API). Does nothing where it is missing.
 */
export function setMusicAudioSession(nav: MediaNavigator): void {
  if (nav.audioSession !== undefined) {
    try {
      nav.audioSession.type = "playback";
    } catch {
      // Not allowed here; playback still works.
    }
  }
}

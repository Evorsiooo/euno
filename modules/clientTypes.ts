import type { ComponentType, ReactNode } from "react";
import type { ModuleManifest } from "./types";

/** A block the station switched on under Homepage settings, in its order. */
export type PublicBlock = { readonly id: "upNext" | "recent" | "links" | "live" | "nowPlaying"; readonly node: ReactNode };

/**
 * The parts of the public page, handed to a design to lay out. The app draws each one, with its own loading and failure
 * states; a part is null where there is nothing to show. A design that leaves a part out takes it off the page.
 */
export type PublicParts = {
  readonly name: string;
  readonly tagline: string;
  /** The station's logo, or null when it has none: draw the name then. */
  readonly logo: ReactNode;
  /** The notice that a DJ is live. */
  readonly live: ReactNode;
  /** Null when the station switched Now playing off. */
  readonly player: null | {
    /** Sleeve on a turning record with Play on it. Use it or `cover` with `play`, not both. */
    readonly turntable: ReactNode;
    readonly cover: ReactNode;
    readonly play: ReactNode;
    /** The title and artist, large and centred. Use it or `line`, not both. */
    readonly words: ReactNode;
    /** The title and artist, compact and left. */
    readonly line: ReactNode;
  };
  /** The station's blocks before and after Now playing. */
  readonly before: readonly PublicBlock[];
  readonly after: readonly PublicBlock[];
  /** Another way to draw "Up next": a line through the day. It starts with the player, so do not draw the player again. */
  readonly timeline: ReactNode;
  /** Another way to draw "Up next": large cards. */
  readonly showCards: ReactNode;
  /** What switched-on modules add to the page. */
  readonly modules: ReactNode;
  readonly schedule: ReactNode;
  readonly replays: ReactNode;
};

/** What a slot tells the component in it. Grows only when a module needs more. */
export type ModuleSlotProps = {
  /** For a design (`public.design`): what it lays out. */
  readonly page?: PublicParts;
  /** The track the slot is about, where the screen knows it. */
  readonly trackId?: string | null;
  /** The replay the slot is on, on a replay's page. */
  readonly replayId?: string | null;
  /** For a part on the Modules page: the module changed its own settings, so the form reads them again. */
  readonly onSettingsChanged?: () => void;
  /**
   * Where the track is now, from its start, or null when that is not known. Given only where the screen follows
   * the song: the Now playing dialog at full quality.
   */
  readonly positionMs?: (() => number | null) | undefined;
  /** False where the player runs below full quality, so a part can leave itself out. */
  readonly fullQuality?: boolean;
  /**
   * Adds one audio file to the Library the way Add tracks does, for a module whose manifest asks for `library.add`
   * (given on the Modules page only).
   */
  readonly addTrack?: (file: File, signal: AbortSignal) => Promise<{ readonly trackId: string; readonly added: boolean } | { readonly failed: string }>;
};

export interface ClientModule {
  readonly manifest: ModuleManifest;
  /**
   * One loader per `componentId` of the manifest. Loaded only when the module is on and its
   * place is on screen, so a module that is off costs a listener nothing.
   */
  readonly components: Readonly<Record<string, () => Promise<ComponentType<ModuleSlotProps>>>>;
  /**
   * For a module that would keep something on the visitor's device that needs their yes: what it is and why, in one
   * sentence. The app then asks, and the module keeps nothing until `consentGiven` says so (`app/entities/consent`).
   */
  readonly consent?: string;
  /**
   * For a module that needs to know someone is listening. Loaded and started when a player on this page wants sound
   * while the module is on; the returned function stops it. `heard` says whether sound is coming out right now.
   */
  readonly listening?: () => Promise<(heard: () => boolean) => () => void>;
}

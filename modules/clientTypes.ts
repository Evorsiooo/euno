import type { ComponentType } from "react";
import type { ModuleManifest } from "./types";

/** What a slot tells the component in it. Grows only when a module needs more. */
export type ModuleSlotProps = {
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

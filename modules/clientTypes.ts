import type { ComponentType } from "react";
import type { ModuleManifest } from "./types";

/** What a slot tells the component in it. Grows only when a module needs more. */
export type ModuleSlotProps = {
  /** The track the slot is about, where the screen knows it. */
  readonly trackId?: string | null;
  /** The replay the slot is on, on a replay's page. */
  readonly replayId?: string | null;
};

export interface ClientModule {
  readonly manifest: ModuleManifest;
  /**
   * One loader per `componentId` of the manifest. Loaded only when the module is on and its
   * place is on screen, so a module that is off costs a listener nothing.
   */
  readonly components: Readonly<Record<string, () => Promise<ComponentType<ModuleSlotProps>>>>;
}

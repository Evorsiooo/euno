/**
 * What an optional module says about itself (ADR 0005, decision 4). This file holds plain data
 * only: the server part is in `serverTypes.ts`, the browser part in `clientTypes.ts`.
 */

/**
 * The closed set of places a module may add to a screen (docs/ux-spec.md section 9). A module
 * cannot add a menu entry or draw anywhere else.
 */
export type UiSlotId =
  | "player.belowControls"
  | "station.homeBlock"
  | "replay.details"
  | "studio.onair"
  | "studio.panel"
  | "admin.listeners"
  | "admin.tab"
  | "library.track"
  | "connect.screen";

export type ModuleCapability =
  | "public.read"
  | "public.write"
  | "studio.onair"
  | "studio.panel"
  | "admin.manage"
  /** Its admin part is handed `addTrack`. */
  | "library.add"
  /** It takes tracks off the air and puts them back, so the Library does not offer the way back itself. */
  | "library.off_air";

export interface ModuleUiSlotContribution {
  readonly slotId: UiSlotId;
  /** Looked up in the module's browser part. */
  readonly componentId: string;
  /** Heading shown above the component. */
  readonly title: string;
  /** Lower comes first when several modules fill the same slot. */
  readonly order: number;
}

export interface ModuleManifest {
  /** Lower-case words joined by `-`. Also the folder name and the API prefix. Never changes once released. */
  readonly id: string;
  readonly schemaVersion: 1;
  readonly version: string;
  /** Shown on the Modules page. */
  readonly displayName: string;
  readonly description: string;
  /** Ids of modules that must be on for this one to work. */
  readonly requires: readonly string[];
  /** Access is set on each route, never here. Only `library.add` and `library.off_air` change what the app shows. */
  readonly capabilities: readonly ModuleCapability[];
  readonly apiPrefix: `/api/modules/${string}`;
  readonly uiSlots: readonly ModuleUiSlotContribution[];
}

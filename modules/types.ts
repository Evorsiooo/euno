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
  | "connect.screen"
  /** A part of "Your settings", opened from the account menu: what belongs to the person's own account. */
  | "account.settings"
  /** The whole public page: a module here is a design an admin can pick under Appearance, never switched on. */
  | "public.design";

export type ModuleCapability = "public.read" | "public.write" | "studio.onair" | "studio.panel" | "admin.manage";

/**
 * What a module asks the app for, beyond keeping its own data. The app hands it nothing else, and the Modules page
 * lists these before it is switched on.
 */
export type ModuleNeed =
  /** See songs, playlists, replays and play history. */
  | "library.read"
  /** Add songs and playlists; its admin part is handed `addTrack`. */
  | "library.add"
  /** Take songs off the air and put them back, so the Library does not offer the way back itself. */
  | "library.off_air"
  /** Change which songs the Auto-DJ picks (`ServerModule.autoDj`). */
  | "autodj"
  /** Refuse to let a visitor listen (`ServerModule.mayListen`). */
  | "listeners.refuse"
  /** Add songs to what plays next. */
  | "queue"
  /** Bring people into live voice. */
  | "voice"
  | "people.names"
  /** Use the app in the name of any account, admins included. */
  | "people.act";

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
  /** Where its own routes and screens sit. Information only: access is set on each route. */
  readonly capabilities: readonly ModuleCapability[];
  readonly needs: readonly ModuleNeed[];
  /** Hosts its server part connects to, or `*` for addresses an admin types. */
  readonly connects?: readonly string[];
  /** The app's own routes its browser part calls, as the person looking at the page. */
  readonly appCalls?: readonly string[];
  readonly apiPrefix: `/api/modules/${string}`;
  readonly uiSlots: readonly ModuleUiSlotContribution[];
}

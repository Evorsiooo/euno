import type { UserRole } from "../platform/contracts";

/**
 * Named UI extension slots available to optional modules (ADR 0005).
 * Closed union prevents modules from injecting arbitrary global DOM outside
 * reviewed layout regions.
 */
export type UiSlotId =
  | "player.belowControls"
  | "station.homeBlock"
  | "studio.panel"
  | "admin.tab";

export type ModuleCapability =
  | "public.read"
  | "public.write"
  | "studio.panel"
  | "admin.manage";

export interface ModuleNavContribution {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  readonly shell: "public" | "studio" | "admin";
  readonly requiredRole: UserRole | "public";
}

export interface ModuleUiSlotContribution {
  readonly slotId: UiSlotId;
  readonly componentId: string;
  readonly title: string;
  readonly order: number;
}

export interface ModuleManifest {
  readonly id: string;
  readonly schemaVersion: 1;
  readonly version: string;
  readonly displayName: string;
  readonly description: string;
  readonly capabilities: readonly ModuleCapability[];
  readonly apiPrefix: `/api/modules/${string}`;
  readonly navItems: readonly ModuleNavContribution[];
  readonly uiSlots: readonly ModuleUiSlotContribution[];
}

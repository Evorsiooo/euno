import type { ModuleRegistry } from "../../modules/registry";
import type { ModuleNavContribution, ModuleUiSlotContribution, UiSlotId } from "../../modules/types";

/**
 * Hard ceiling on top-level navigation items per shell (ADR 0005 Lock #2).
 * Prevents unapproved menu sprawl when optional modules or features are added.
 */
export const MAX_TOP_LEVEL_NAV_ITEMS = 5;

export type ShellId = "public" | "studio" | "admin";

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly path: `/${string}`;
  readonly shell: ShellId;
  readonly source: "core" | "module";
}

export const CORE_NAV_ITEMS: readonly NavItem[] = [
  { id: "listen", label: "Listen", path: "/", shell: "public", source: "core" },
  { id: "schedule", label: "Schedule", path: "/schedule", shell: "public", source: "core" },
  { id: "studio", label: "Studio", path: "/studio", shell: "studio", source: "core" },
  { id: "admin", label: "Admin", path: "/admin", shell: "admin", source: "core" },
];

export const ALLOWED_UI_SLOTS: readonly UiSlotId[] = [
  "player.belowControls",
  "station.homeBlock",
  "studio.panel",
  "admin.tab",
];

function isValidSlotId(slotId: UiSlotId): boolean {
  return ALLOWED_UI_SLOTS.includes(slotId);
}

function normalizeRoutePath(path: string): `/${string}` {
  if (!path.startsWith("/")) {
    throw new Error(`Module nav path must start with '/': ${path}`);
  }
  return `/${path.slice(1)}`;
}

function toNavItem(contribution: ModuleNavContribution): NavItem {
  return {
    id: contribution.id,
    label: contribution.label,
    path: normalizeRoutePath(contribution.path),
    shell: contribution.shell,
    source: "module",
  };
}

/**
 * Builds the closed top-level navigation list for a single shell from core
 * items plus active module contributions while enforcing uniqueness and
 * `MAX_TOP_LEVEL_NAV_ITEMS` per shell.
 */
export function buildTopLevelNav(
  shell: ShellId,
  moduleRegistry: ModuleRegistry,
  baseItems: readonly NavItem[] = CORE_NAV_ITEMS,
): readonly NavItem[] {
  const combined: NavItem[] = baseItems.filter((item) => item.shell === shell);

  for (const contribution of moduleRegistry.getNavItems(shell)) {
    combined.push(toNavItem(contribution));
  }

  if (combined.length > MAX_TOP_LEVEL_NAV_ITEMS) {
    throw new Error(
      `Top-level navigation cap exceeded for shell "${shell}": ${combined.length} > ${MAX_TOP_LEVEL_NAV_ITEMS}`,
    );
  }

  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();
  for (const item of combined) {
    if (seenIds.has(item.id)) {
      throw new Error(`Duplicate navigation item id: ${item.id}`);
    }
    if (seenPaths.has(item.path)) {
      throw new Error(`Duplicate navigation item path: ${item.path}`);
    }
    seenIds.add(item.id);
    seenPaths.add(item.path);
  }

  return combined;
}

/**
 * Returns deterministic, validated module UI slot contributions for a closed slot ID.
 */
export function getRegisteredSlotContributions(
  moduleRegistry: ModuleRegistry,
  slotId: UiSlotId,
): readonly ModuleUiSlotContribution[] {
  if (!isValidSlotId(slotId)) {
    throw new Error(`Unregistered UI slot: ${slotId}`);
  }
  return moduleRegistry.getSlotItems(slotId);
}

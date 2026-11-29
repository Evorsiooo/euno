import type { ModuleManifest, ModuleNavContribution, ModuleUiSlotContribution, UiSlotId } from "./types";

declare const __EUNO_MODULES_ENABLED__: boolean | undefined;

export interface ModuleRegistryOptions {
  readonly enabled?: boolean;
  readonly manifests?: readonly ModuleManifest[];
}

export interface ModuleRegistry {
  readonly enabled: boolean;
  list(): readonly ModuleManifest[];
  getById(id: string): ModuleManifest | undefined;
  getNavItems(shell: ModuleNavContribution["shell"]): readonly ModuleNavContribution[];
  getSlotItems(slotId: UiSlotId): readonly ModuleUiSlotContribution[];
}

/**
 * Central optional-module registry (ADR 0005).
 *
 * When `enabled` is `false` (for example during `npm run build:no-modules`),
 * all optional module manifests are omitted so `core/` and base `app/` compile
 * and execute without optional module dependencies.
 */
export function createModuleRegistry(options: ModuleRegistryOptions = {}): ModuleRegistry {
  const defaultEnabled =
    typeof __EUNO_MODULES_ENABLED__ === "boolean" ? __EUNO_MODULES_ENABLED__ : true;
  const enabled = options.enabled ?? defaultEnabled;

  // Phase 1 ships zero active optional modules by default; Phase 5 registers built-in manifests here.
  const registered: readonly ModuleManifest[] = enabled ? (options.manifests ?? []) : [];

  const byId = new Map<string, ModuleManifest>();
  for (const manifest of registered) {
    if (byId.has(manifest.id)) {
      throw new Error(`Duplicate module manifest id: ${manifest.id}`);
    }
    byId.set(manifest.id, manifest);
  }

  return {
    enabled,
    list: () => registered,
    getById: (id) => byId.get(id),
    getNavItems: (shell) =>
      registered.flatMap((manifest) => manifest.navItems.filter((item) => item.shell === shell)),
    getSlotItems: (slotId) =>
      registered
        .flatMap((manifest) => manifest.uiSlots.filter((slot) => slot.slotId === slotId))
        .sort((a, b) => a.order - b.order),
  };
}

export const defaultModuleRegistry: ModuleRegistry = createModuleRegistry();

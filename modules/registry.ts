import type { ModuleManifest, ModuleUiSlotContribution, UiSlotId } from "./types";

/**
 * The rules every module list obeys, on the server and in the browser (ADR 0005). The lists
 * themselves are `server.ts` and `client.ts`, which find every folder in `modules/`.
 */

const MODULE_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/** Keeps the storage key `module-<id>` and the saved list within the settings limits. */
const MAX_ID_LENGTH = 40;

interface Listed {
  readonly manifest: ModuleManifest;
}

/** Throws on a list that cannot work: a bad or repeated id, a wrong prefix, or a `requires` that is not listed earlier. */
export function checkModules<M extends Listed>(modules: readonly M[]): readonly M[] {
  const seen = new Set<string>();
  for (const { manifest } of modules) {
    const { id } = manifest;
    if (!MODULE_ID.test(id) || id.length > MAX_ID_LENGTH) throw new Error(`Bad module id: ${id}`);
    if (seen.has(id)) throw new Error(`Duplicate module id: ${id}`);
    if (manifest.apiPrefix !== `/api/modules/${id}`) throw new Error(`Module ${id} must use the prefix /api/modules/${id}`);
    // "Listed earlier" also rules out two modules that need each other.
    const missing = manifest.requires.find((needed) => !seen.has(needed));
    if (missing !== undefined) throw new Error(`Module ${id} needs ${missing} listed before it`);
    seen.add(id);
    // Nothing may widen what a module asks for after the app has read it.
    Object.values(manifest).forEach(Object.freeze);
    Object.freeze(manifest);
  }
  return modules;
}

/** The modules that are on: switched on by the admin, and every module they need is on too. */
export function activeModules<M extends Listed>(modules: readonly M[], switchedOn: readonly string[]): readonly M[] {
  const active = new Set<string>();
  return modules.filter(({ manifest }) => {
    const on = switchedOn.includes(manifest.id) && manifest.requires.every((needed) => active.has(needed));
    if (on) active.add(manifest.id);
    return on;
  });
}

/** What the given modules put into one slot, in display order. */
export function slotItems(
  modules: readonly Listed[],
  slotId: UiSlotId,
): readonly (ModuleUiSlotContribution & { readonly moduleId: string })[] {
  return modules
    .flatMap(({ manifest }) => manifest.uiSlots.filter((slot) => slot.slotId === slotId).map((slot) => ({ ...slot, moduleId: manifest.id })))
    .sort((a, b) => a.order - b.order);
}

/** The designs for the public page, in display order: each module's `public.design` part. */
export function designsIn(modules: readonly Listed[]): readonly { readonly id: string; readonly componentId: string; readonly name: string; readonly about: string }[] {
  const order = slotItems(modules, "public.design");
  return order.map((item) => {
    const manifest = modules.find((module) => module.manifest.id === item.moduleId)!.manifest;
    return { id: item.moduleId, componentId: item.componentId, name: manifest.displayName, about: manifest.description };
  });
}

/** Folder order is by name; a module another one needs is moved ahead of it (`checkModules` insists). */
export function inNeedOrder<M extends { readonly manifest: { readonly id: string; readonly requires: readonly string[] } }>(found: Readonly<Record<string, M>>): M[] {
  const byId = new Map(Object.keys(found).sort().map((path) => found[path]).filter((module): module is M => module !== undefined).map((module) => [module.manifest.id, module]));
  const ordered = new Map<string, M>();
  const visiting = new Set<string>();
  const add = (id: string): void => {
    const module = byId.get(id);
    if (module === undefined || ordered.has(id) || visiting.has(id)) return;
    visiting.add(id);
    module.manifest.requires.forEach(add);
    ordered.set(id, module);
  };
  [...byId.keys()].forEach(add);
  return [...ordered.values()];
}

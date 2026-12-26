/** What the Modules page lists, and what a switch does to the list that is saved. */
export type ListedModule = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly requires: readonly string[];
  /** What it can reach, in plain words, shown before it is switched on. */
  readonly uses?: string;
};

/** `id` and everything it needs, or everything that needs it. */
function related(modules: readonly ListedModule[], id: string, on: boolean): ReadonlySet<string> {
  const found = new Set([id]);
  for (let size = 0; size !== found.size; ) {
    size = found.size;
    for (const module of modules) {
      if (on && found.has(module.id)) module.requires.forEach((needed) => found.add(needed));
      if (!on && module.requires.some((needed) => found.has(needed))) found.add(module.id);
    }
  }
  return found;
}

/** Turning a module on turns on what it needs; turning one off turns off what needs it. The order is the list's own. */
export function switchModule(modules: readonly ListedModule[], enabled: readonly string[], id: string, on: boolean): readonly string[] {
  const changed = related(modules, id, on);
  return modules.map((module) => module.id).filter((other) => (changed.has(other) ? on : enabled.includes(other)));
}

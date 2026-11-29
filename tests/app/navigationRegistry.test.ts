import { describe, expect, it } from "vitest";
import {
  buildTopLevelNav,
  CORE_NAV_ITEMS,
  getRegisteredSlotContributions,
  MAX_TOP_LEVEL_NAV_ITEMS,
} from "../../app/navigation/registry";
import { templateModuleManifest } from "../../modules/_template/manifest";
import { createModuleRegistry } from "../../modules/registry";
import type { ModuleManifest } from "../../modules/types";

function makeTestModule(overrides: Partial<ModuleManifest> = {}): ModuleManifest {
  return {
    ...templateModuleManifest,
    id: "test-mod",
    ...overrides,
  };
}

describe("app/navigation/registry & modules/registry", () => {
  it("builds per-shell core navigation cleanly when optional modules are disabled", () => {
    const disabledRegistry = createModuleRegistry({
      enabled: false,
      manifests: [
        makeTestModule({
          navItems: [
            {
              id: "mod-nav",
              label: "Module Tab",
              path: "/mod",
              shell: "public",
              requiredRole: "public",
            },
          ],
        }),
      ],
    });

    expect(disabledRegistry.enabled).toBe(false);
    expect(disabledRegistry.list()).toHaveLength(0);

    expect(buildTopLevelNav("public", disabledRegistry)).toEqual(
      CORE_NAV_ITEMS.filter((item) => item.shell === "public"),
    );
    expect(buildTopLevelNav("studio", disabledRegistry)).toEqual(
      CORE_NAV_ITEMS.filter((item) => item.shell === "studio"),
    );
    expect(buildTopLevelNav("admin", disabledRegistry)).toEqual(
      CORE_NAV_ITEMS.filter((item) => item.shell === "admin"),
    );
  });

  it("enforces MAX_TOP_LEVEL_NAV_ITEMS per shell and rejects duplicates or invalid paths", () => {
    // Public shell starts with 2 core items; 3 module items reaches exact cap (5) even with other shells populated.
    const atCapModule = makeTestModule({
      navItems: [
        { id: "p1", label: "P1", path: "/p1", shell: "public", requiredRole: "public" },
        { id: "p2", label: "P2", path: "/p2", shell: "public", requiredRole: "public" },
        { id: "p3", label: "P3", path: "/p3", shell: "public", requiredRole: "public" },
        { id: "s1", label: "S1", path: "/s1", shell: "studio", requiredRole: "dj" },
      ],
    });
    const atCapRegistry = createModuleRegistry({ enabled: true, manifests: [atCapModule] });
    expect(buildTopLevelNav("public", atCapRegistry)).toHaveLength(MAX_TOP_LEVEL_NAV_ITEMS);
    expect(buildTopLevelNav("studio", atCapRegistry)).toHaveLength(2);

    // Adding a 4th public item (total 6 > 5) must fail closed.
    const overCapModule = makeTestModule({
      navItems: [
        { id: "m1", label: "M1", path: "/m1", shell: "public", requiredRole: "public" },
        { id: "m2", label: "M2", path: "/m2", shell: "public", requiredRole: "public" },
        { id: "m3", label: "M3", path: "/m3", shell: "public", requiredRole: "public" },
        { id: "m4", label: "M4", path: "/m4", shell: "public", requiredRole: "public" },
      ],
    });
    expect(() =>
      buildTopLevelNav("public", createModuleRegistry({ enabled: true, manifests: [overCapModule] })),
    ).toThrow(/cap exceeded/i);

    const duplicateIdModule = makeTestModule({
      navItems: [
        { id: "listen", label: "Dup", path: "/dup", shell: "public", requiredRole: "public" },
      ],
    });
    expect(() =>
      buildTopLevelNav(
        "public",
        createModuleRegistry({ enabled: true, manifests: [duplicateIdModule] }),
      ),
    ).toThrow(/Duplicate navigation item id/);

    const badPathModule = makeTestModule({
      navItems: [
        { id: "bad", label: "Bad", path: "no-slash", shell: "public", requiredRole: "public" },
      ],
    });
    expect(() =>
      buildTopLevelNav("public", createModuleRegistry({ enabled: true, manifests: [badPathModule] })),
    ).toThrow(/must start with '\/'/);
  });

  it("sorts registered UI slot contributions and rejects unknown slot IDs", () => {
    const slottedModule = makeTestModule({
      uiSlots: [
        { slotId: "station.homeBlock", componentId: "b", title: "Second", order: 20 },
        { slotId: "station.homeBlock", componentId: "a", title: "First", order: 10 },
      ],
    });
    const registry = createModuleRegistry({ enabled: true, manifests: [slottedModule] });
    const slots = getRegisteredSlotContributions(registry, "station.homeBlock");
    expect(slots.map((s) => s.componentId)).toEqual(["a", "b"]);

    expect(() =>
      getRegisteredSlotContributions(
        registry,
        // Deliberately passing invalid runtime slot id to verify fail-closed guard.
        "invalid.slot" as unknown as "station.homeBlock",
      ),
    ).toThrow(/Unregistered UI slot/);
  });
});

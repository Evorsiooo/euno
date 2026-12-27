import { describe, expect, it } from "vitest";
import {
  allRoutes,
  CHILD_CAP,
  EMBED_PATH,
  findRoute,
  menuOf,
  FRAME_SLOTS,
  MODULE_SLOT_HOSTS,
  NAVIGATION,
  routePath,
  staffMenu,
  TOP_LEVEL_CAP,
  type ShellId,
} from "../../app/navigation/registry";

const SHELLS: readonly ShellId[] = ["public", "studio", "admin"];

describe("closed navigation registry", () => {
  it("keeps every menu within its cap, two levels deep at most", () => {
    for (const shell of SHELLS) {
      expect(NAVIGATION[shell].length).toBeGreaterThan(0);
      expect(NAVIGATION[shell].length).toBeLessThanOrEqual(TOP_LEVEL_CAP[shell]);
      for (const entry of NAVIGATION[shell]) {
        const children = entry.children ?? [];
        expect(children.length).toBeLessThanOrEqual(CHILD_CAP);
        for (const child of children) {
          expect(child.children).toBeUndefined();
        }
      }
    }
  });

  it("shows Listeners only while a module fills it", () => {
    expect(menuOf("admin", new Set()).map((e) => e.label)).not.toContain("Listeners");
    expect(menuOf("admin", new Set(["admin.listeners"])).map((e) => e.label)).toContain("Listeners");
  });

  it("matches the menus written in docs/ux-spec.md", () => {
    expect(NAVIGATION.public.map((e) => e.label)).toEqual(["Home", "Schedule", "Replays"]);
    expect(NAVIGATION.studio.map((e) => e.label)).toEqual(["Live", "Audio check", "Replays"]);
    expect(NAVIGATION.admin.map((e) => e.label)).toEqual(["Overview", "Library", "Playlists", "Schedule", "DJs and users", "Listeners", "History", "Settings"]);
    const settings = NAVIGATION.admin.find((e) => e.id === "settings");
    expect(settings?.children?.map((e) => e.label)).toEqual([
      "Station",
      "Appearance",
      "Homepage",
      "Voice",
      "Studio defaults",
      "Rotation",
      "Storage",
      "Limits and usage",
      "Modules",
      "Updates",
      "Advanced",
      "Audit log",
    ]);
  });

  it("gives DJs the Studio pages only, and admins everything in one menu", () => {
    expect(staffMenu("dj", new Set()).map((e) => e.label)).toEqual(["Live", "Audio check", "Replays"]);
    expect(staffMenu("admin", new Set()).map((e) => e.label)).toEqual(["Overview", "Live", "Audio check", "Replays", "Library", "Playlists", "Schedule", "DJs and users", "History", "Settings"]);
  });

  it("has no duplicate or malformed paths and no orphan route", () => {
    const paths = allRoutes().map(routePath);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      expect(path.startsWith("/")).toBe(true);
      expect(path.length === 1 || !path.endsWith("/")).toBe(true);
    }
    for (const route of allRoutes()) {
      const path = routePath(route);
      expect(findRoute(path)).toEqual(route);
    }
  });

  it("keeps each shell under its own address prefix", () => {
    for (const entry of NAVIGATION.studio) expect(entry.path.startsWith("/studio")).toBe(true);
    for (const entry of NAVIGATION.admin) expect(entry.path.startsWith("/admin")).toBe(true);
    for (const entry of NAVIGATION.public) expect(entry.path.startsWith("/studio") || entry.path.startsWith("/admin")).toBe(false);
  });

  it("finds a route with a trailing slash and refuses unknown addresses", () => {
    expect(findRoute("/admin/library/")?.kind).toBe("page");
    expect(findRoute(EMBED_PATH)?.kind).toBe("embed");
    expect(findRoute("/nope")).toBeUndefined();
    expect(findRoute("/design-showcase")).toBeUndefined();
  });

  it("places every frame slot and every module slot", () => {
    expect(Object.keys(FRAME_SLOTS).sort()).toEqual(["embed.player", "player.bar", "shell.account", "studio.session"]);
    expect(Object.keys(MODULE_SLOT_HOSTS).sort()).toEqual(["account.settings", "admin.listeners", "admin.tab", "connect.screen", "library.track", "player.belowControls", "public.design", "replay.details", "station.homeBlock", "studio.onair", "studio.panel"]);
  });
});

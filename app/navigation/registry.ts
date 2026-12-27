import type { UiSlotId } from "../../modules/types";

/**
 * The closed navigation and slot registry (ADR 0005, decision 4).
 *
 * Every screen a person can reach, every menu entry and every place a controller or a module
 * can mount is listed here, once. Nothing else may add a menu entry or a mount point, and a test
 * (`tests/app/navigation.test.ts`) fails on an orphan route, a duplicate path, a menu bigger than its cap
 * or a slot that is not placed. Optional modules never add entries: they fill slots, and "Listeners" shows
 * only while one of them needs it (ux-spec section 9).
 */

export type ShellId = "public" | "studio" | "admin";

export type NavEntry = {
  readonly id: string;
  readonly label: string;
  readonly path: string;
  /** Small heading above a run of entries in the side menu. */
  readonly group?: string;
  /** Second level (two levels at most). Shown under the entry while the person is inside it. */
  readonly children?: readonly NavEntry[];
  /** In the menu only while an optional module fills this slot (the address always exists). */
  readonly needsSlot?: UiSlotId;
};

/** Most top-level entries a shell menu may have. Chosen so the menu stays one short flat list (design guide section 7). */
export const TOP_LEVEL_CAP: Readonly<Record<ShellId, number>> = { public: 5, studio: 5, admin: 8 };

/** Most second-level entries under one top-level entry. */
export const CHILD_CAP = 12;

const SETTINGS_PAGES: readonly NavEntry[] = [
  { id: "station", group: "Your station", label: "Station", path: "/admin/settings/station" },
  { id: "appearance", group: "Your station", label: "Appearance", path: "/admin/settings/appearance" },
  { id: "homepage", group: "Your station", label: "Homepage", path: "/admin/settings/homepage" },
  { id: "voice", group: "On air", label: "Voice", path: "/admin/settings/voice" },
  { id: "studio-defaults", group: "On air", label: "Studio defaults", path: "/admin/settings/studio-defaults" },
  { id: "rotation", group: "On air", label: "Rotation", path: "/admin/settings/rotation" },
  { id: "storage", group: "Files and limits", label: "Storage", path: "/admin/settings/storage" },
  { id: "limits", group: "Files and limits", label: "Limits and usage", path: "/admin/settings/limits" },
  { id: "modules", group: "System", label: "Modules", path: "/admin/settings/modules" },
  { id: "updates", group: "System", label: "Updates", path: "/admin/settings/updates" },
  { id: "advanced", group: "System", label: "Advanced", path: "/admin/settings/advanced" },
  { id: "audit-log", group: "System", label: "Audit log", path: "/admin/settings/audit-log" },
];

/** The menus. Names and order come from docs/ux-spec.md sections 3, 4, 5 and 7. */
export const NAVIGATION: Readonly<Record<ShellId, readonly NavEntry[]>> = {
  public: [
    { id: "home", label: "Home", path: "/" },
    { id: "schedule", group: "Radio", label: "Schedule", path: "/schedule" },
    { id: "replays", label: "Replays", path: "/replays" },
  ],
  studio: [
    { id: "live", group: "Studio", label: "Live", path: "/studio" },
    { id: "audio-check", group: "Studio", label: "Audio check", path: "/studio/audio-check" },
    { id: "replays", group: "Studio", label: "Replays", path: "/studio/replays" },
  ],
  admin: [
    { id: "overview", label: "Overview", path: "/admin" },
    { id: "library", group: "Radio", label: "Library", path: "/admin/library" },
    { id: "playlists", group: "Radio", label: "Playlists", path: "/admin/playlists" },
    { id: "schedule", label: "Schedule", path: "/admin/schedule" },
    { id: "users", group: "People", label: "DJs and users", path: "/admin/users" },
    { id: "listeners", group: "People", label: "Listeners", path: "/admin/listeners", needsSlot: "admin.listeners" },
    { id: "history", group: "Station", label: "History", path: "/admin/history" },
    { id: "settings", group: "Station", label: "Settings", path: "/admin/settings", children: SETTINGS_PAGES },
  ],
};

/** A shell's menu as it shows now: entries that wait for a module appear once one fills their slot. */
export function menuOf(shell: ShellId, filled: ReadonlySet<UiSlotId>): readonly NavEntry[] {
  return NAVIGATION[shell].filter((entry) => entry.needsSlot === undefined || filled.has(entry.needsSlot));
}

/** The Admin pages a Music manager has besides the Studio. The server holds the same line by permission. */
export const MANAGER_PAGES: readonly string[] = ["/admin/library", "/admin/playlists", "/admin/schedule"];

/**
 * Studio and Admin are one panel with one menu. A DJ sees the Studio entries; a Music manager also sees the Library,
 * playlists and schedule; an admin also sees Overview above them and the station's pages below. The addresses stay as
 * they are.
 */
export function staffMenu(role: "admin" | "manager" | "dj" | "listener", filled: ReadonlySet<UiSlotId>): readonly NavEntry[] {
  if (role === "manager") return [...menuOf("studio", filled), ...menuOf("admin", filled).filter((entry) => MANAGER_PAGES.includes(entry.path))];
  if (role !== "admin") return menuOf("studio", filled);
  const [overview, ...rest] = menuOf("admin", filled);
  return [...(overview === undefined ? [] : [overview]), ...menuOf("studio", filled), ...rest];
}

/** The embeddable frame. It has no menu: it is one compact row that another site puts in an iframe. */
export const EMBED_PATH = "/embed";

/**
 * The three plain screens outside the shells (ux-spec 3.6): no menu, only the station name. They are never in a menu;
 * the sign-in page is reached by the Sign in link in the Public menu and the other two by a link on the sign-in page or a code from an admin.
 */
export const AUTH_SCREENS = [
  { screen: "sign-in", label: "Sign in", path: "/sign-in" },
  { screen: "reset", label: "Use a reset code", path: "/sign-in/reset" },
  { screen: "setup", label: "Set up", path: "/setup" },
  { screen: "sso", label: "Sign in", path: "/sign-in/sso" },
] as const;

/**
 * The plain screen an AI tool sends a person to, to allow it in (ux-spec 9). In no menu; the `mcp` module draws it.
 */
export const CONNECT_PATH = "/connect-ai";

export type AuthScreenId = (typeof AUTH_SCREENS)[number]["screen"];

export type Route =
  | { readonly kind: "page"; readonly shell: ShellId; readonly entry: NavEntry; readonly parent?: NavEntry }
  | { readonly kind: "embed"; readonly path: typeof EMBED_PATH }
  | { readonly kind: "connect"; readonly path: typeof CONNECT_PATH }
  | { readonly kind: "auth"; readonly screen: AuthScreenId; readonly label: string; readonly path: string };

/** The address of a route, whatever its kind. */
export function routePath(route: Route): string {
  return route.kind === "page" ? route.entry.path : route.path;
}

/** Every reachable route, derived from the menus so a screen cannot exist without a menu entry. */
export function allRoutes(): readonly Route[] {
  const routes: Route[] = [
    { kind: "embed", path: EMBED_PATH },
    { kind: "connect", path: CONNECT_PATH },
    ...AUTH_SCREENS.map((a): Route => ({ kind: "auth", ...a })),
  ];
  for (const shell of ["public", "studio", "admin"] as const) {
    for (const entry of NAVIGATION[shell]) {
      routes.push({ kind: "page", shell, entry });
      for (const child of entry.children ?? []) {
        routes.push({ kind: "page", shell, entry: child, parent: entry });
      }
    }
  }
  return routes;
}

/** Finds the route for an address, ignoring a trailing slash. `undefined` means "no such page". */
export function findRoute(pathname: string): Route | undefined {
  const clean = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return allRoutes().find((route) => routePath(route) === clean);
}

/** Places where something that outlives navigation, or a module, can mount. Empty in Phase 3. */
export const FRAME_SLOTS = {
  /** The persistent Player (bar and Now playing). Public shell only, so it keeps playing between Public screens (built in Phase 4 step 3). */
  "player.bar": { shell: "public" },
  /** The persistent Studio session controller (the On air bar). Above every shell, so a live broadcast survives moving between shells (Phase 4 step 4). */
  "studio.session": { shell: "all" },
  /** The account menu (change password, sign out, links to the other shells). Studio and Admin side navs (Phase 4 step 1). */
  "shell.account": { shell: "studio-admin" },
  /** The player inside the embeddable frame (Phase 4 step 3). */
  "embed.player": { shell: "embed" },
} as const satisfies Record<string, { shell: string }>;

export type FrameSlotId = keyof typeof FRAME_SLOTS;

/** Where each module slot of `modules/types.ts` is hosted. A new module slot id fails typecheck until it is placed here. */
export const MODULE_SLOT_HOSTS: Readonly<Record<UiSlotId, ShellId>> = {
  "player.belowControls": "public",
  "station.homeBlock": "public",
  "studio.onair": "studio",
  "studio.panel": "studio",
  "admin.listeners": "admin",
  "admin.tab": "admin",
  "replay.details": "public",
  "library.track": "admin",
  "connect.screen": "public",
  "account.settings": "studio",
  "public.design": "public",
};

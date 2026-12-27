import type { UserRole } from "../../../platform/contracts";

export type { UserRole };

/** The three shells a person can open and the address each one starts at. */
export const SHELL_HOMES = { public: "/", studio: "/studio", admin: "/admin" } as const;

/** The shell a role lands in after signing in (ux-spec 3.6). An unknown role lands on Public. */
export function homeFor(role: UserRole | null): string {
  if (role === "admin") return SHELL_HOMES.admin;
  if (role === "dj" || role === "manager") return SHELL_HOMES.studio;
  return SHELL_HOMES.public;
}

/** Every shell the role may open, in menu order: the account menu lists them (ux-spec section 1). The server still checks every request. */
export function shellsFor(role: UserRole): readonly { readonly label: string; readonly path: string }[] {
  const shells: { label: string; path: string }[] = [{ label: "Public site", path: SHELL_HOMES.public }];
  if (role === "dj" || role === "manager" || role === "admin") shells.push({ label: "Studio", path: SHELL_HOMES.studio });
  if (role === "admin") shells.push({ label: "Admin", path: SHELL_HOMES.admin });
  return shells;
}

/** The roles that may change the Library, playlists and schedule. */
export const looksAfterMusic = (role: UserRole): boolean => role === "admin" || role === "manager";

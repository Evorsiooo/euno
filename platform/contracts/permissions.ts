import type { ChannelScope, ChannelScopeWire, Permission, SessionPrincipal, UserRole } from "./auth";

/**
 * Permissions each role carries (ADR 0004, decision 4). Admin has all of them.
 * A Music manager is a DJ who also looks after the music: the Library, playlists and the schedule.
 */
const ROLE_PERMISSIONS: Readonly<Record<UserRole, readonly Permission[]>> = {
  admin: ["radio:read", "library:write", "schedule:write", "studio:control", "admin:danger"],
  manager: ["radio:read", "library:write", "schedule:write", "studio:control"],
  dj: ["radio:read", "studio:control"],
  listener: ["radio:read"],
};

export function permissionsForRole(role: UserRole): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && Object.hasOwn(ROLE_PERMISSIONS, value);
}

/** True when the scope covers `channelId`. */
export function scopeCoversChannel(scope: ChannelScope, channelId: string): boolean {
  return scope.kind === "all" || scope.channelIds.includes(channelId);
}

/**
 * The one authorization check every protected route uses.
 * With a `channelId` the permission must apply to that channel; without one the
 * action is site-wide, so the principal's scope must be every channel.
 */
export function hasPermission(
  principal: SessionPrincipal | null,
  permission: Permission,
  channelId?: string,
): boolean {
  if (principal === null || !principal.permissions.includes(permission)) {
    return false;
  }
  return channelId === undefined
    ? principal.channels.kind === "all"
    : scopeCoversChannel(principal.channels, channelId);
}

/** Builds a principal whose permissions come from the role. */
export function makePrincipal(
  fields: Pick<SessionPrincipal, "userId" | "role" | "channels" | "issuedAtUtcMs" | "expiresAtUtcMs">,
): SessionPrincipal {
  return { ...fields, permissions: permissionsForRole(fields.role) };
}

export function channelScopeToWire(scope: ChannelScope): ChannelScopeWire {
  return scope.kind === "all" ? "all" : [...scope.channelIds];
}

/** Parses the wire form; `null` for anything else (including the old `"*"` entry, which is no longer special). */
export function parseChannelScope(value: unknown): ChannelScope | null {
  if (value === "all") {
    return { kind: "all" };
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const channelIds: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.length === 0 || item === "*") {
      return null;
    }
    channelIds.push(item);
  }
  return { kind: "channels", channelIds };
}

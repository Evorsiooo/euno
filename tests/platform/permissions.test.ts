import { describe, expect, it } from "vitest";
import {
  channelScopeToWire,
  hasPermission,
  isUserRole,
  makePrincipal,
  parseChannelScope,
  permissionsForRole,
  scopeCoversChannel,
  type ChannelScope,
  type Permission,
  type SessionPrincipal,
  type UserRole,
} from "../../platform/contracts";

const ALL: ChannelScope = { kind: "all" };
const some = (...channelIds: string[]): ChannelScope => ({ kind: "channels", channelIds });
const principal = (role: UserRole, channels: ChannelScope): SessionPrincipal =>
  makePrincipal({ userId: "u", role, channels, issuedAtUtcMs: 0, expiresAtUtcMs: 1 });

describe("role permissions", () => {
  it("gives each role exactly its permission set", () => {
    expect(permissionsForRole("admin")).toEqual(["radio:read", "library:write", "schedule:write", "studio:control", "admin:danger"]);
    expect(permissionsForRole("dj")).toEqual(["radio:read", "studio:control"]);
    expect(permissionsForRole("listener")).toEqual(["radio:read"]);
  });

  it("builds a principal whose permissions come from the role, not from the caller", () => {
    const made = makePrincipal({ userId: "u", role: "dj", channels: ALL, issuedAtUtcMs: 5, expiresAtUtcMs: 9 });
    expect(made).toEqual({ userId: "u", role: "dj", permissions: ["radio:read", "studio:control"], channels: ALL, issuedAtUtcMs: 5, expiresAtUtcMs: 9 });
  });

  it("recognises only the three roles (including not inherited names)", () => {
    for (const role of ["admin", "dj", "listener"]) expect(isUserRole(role)).toBe(true);
    for (const bad of ["superadmin", "", "ADMIN", "toString", "constructor", "__proto__", null, undefined, 1, {}]) expect(isUserRole(bad)).toBe(false);
  });
});

describe("hasPermission", () => {
  it("denies a missing principal", () => {
    expect(hasPermission(null, "radio:read")).toBe(false);
    expect(hasPermission(null, "radio:read", "main")).toBe(false);
  });

  it("checks the permission first", () => {
    expect(hasPermission(principal("listener", ALL), "studio:control", "main")).toBe(false);
    expect(hasPermission(principal("dj", ALL), "admin:danger", "main")).toBe(false);
    expect(hasPermission(principal("dj", ALL), "studio:control", "main")).toBe(true);
    expect(hasPermission(principal("admin", ALL), "admin:danger", "main")).toBe(true);
  });

  it("applies a channel permission only to channels in scope", () => {
    const dj = principal("dj", some("a", "b"));
    expect(hasPermission(dj, "studio:control", "a")).toBe(true);
    expect(hasPermission(dj, "studio:control", "b")).toBe(true);
    expect(hasPermission(dj, "studio:control", "c")).toBe(false);
    expect(hasPermission(principal("dj", some()), "studio:control", "a")).toBe(false);
  });

  it("treats a site-wide action as needing every channel", () => {
    const perms: readonly Permission[] = ["admin:danger", "radio:read"];
    for (const permission of perms) {
      expect(hasPermission(principal("admin", ALL), permission)).toBe(true);
      expect(hasPermission(principal("admin", some("a")), permission)).toBe(false);
    }
  });

  it("gives the literal channel id '*' no special meaning", () => {
    expect(hasPermission(principal("admin", some("*")), "admin:danger", "main")).toBe(false);
    expect(hasPermission(principal("admin", some("*")), "admin:danger")).toBe(false);
    expect(scopeCoversChannel(some("*"), "main")).toBe(false);
  });
});

describe("channel scope wire form", () => {
  it("round-trips 'all' and channel lists", () => {
    expect(channelScopeToWire(ALL)).toBe("all");
    expect(parseChannelScope("all")).toEqual(ALL);
    expect(channelScopeToWire(some("a", "b"))).toEqual(["a", "b"]);
    expect(parseChannelScope(["a", "b"])).toEqual(some("a", "b"));
    expect(parseChannelScope([])).toEqual(some());
  });

  it("copies the list so the stored form cannot be changed through the scope", () => {
    const ids = ["a"];
    const wire = channelScopeToWire({ kind: "channels", channelIds: ids });
    expect(wire).not.toBe(ids);
  });

  it("rejects everything else, including the old '*' entry", () => {
    for (const bad of [undefined, null, "", "ALL", "*", ["*"], ["a", "*"], [""], [1], ["a", null], {}, 0, true, { kind: "all" }]) {
      expect(parseChannelScope(bad)).toBeNull();
    }
  });
});

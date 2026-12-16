import { describe, expect, it } from "vitest";
import { makeAuditRuntime } from "../../worker/audit";
import { makePrincipal, type AuditLog, type NewAuditEntry } from "../../platform/contracts";

function principal(userId: string) {
  return makePrincipal({ userId, role: "admin", channels: { kind: "all" }, issuedAtUtcMs: 0, expiresAtUtcMs: 1 });
}
function setup(overrides: Partial<AuditLog> = {}) {
  const written: { entry: NewAuditEntry; retainAfter: number }[] = [];
  const log: AuditLog = {
    record: async (entry, retainAfter) => void written.push({ entry, retainAfter }),
    list: async () => [],
    ...overrides,
  };
  const runtime = makeAuditRuntime({
    log,
    now: () => 10 * 86_400_000,
    describe: async (id) => (id === "u1" ? { username: "ann" } : null),
    settings: async () => ({ retentionDays: 3, listPageSize: 2 }),
  });
  return { runtime, written };
}

describe("audit runtime", () => {
  it("keeps the name and the retention cut-off from the admin settings", async () => {
    const { runtime, written } = setup();
    await runtime.record(principal("u1"), { action: "settings.save", target: "http" });
    expect(written).toEqual([
      { entry: { atUtcMs: 864_000_000, actorId: "u1", actorName: "ann", actorKind: "user", action: "settings.save", target: "http" }, retainAfter: 7 * 86_400_000 },
    ]);
  });

  it("uses a neutral name for someone signed in from another site and for a deleted account", async () => {
    const { runtime, written } = setup();
    await runtime.record(principal("sso:abc"), { action: "usage.save", target: null });
    await runtime.record(principal("gone"), { action: "usage.save", target: null });
    expect(written.map((w) => [w.entry.actorId, w.entry.actorName])).toEqual([
      [null, "Signed in from another site"],
      [null, "Signed in from another site"],
    ]);
  });

  it("never throws when the log cannot be written", async () => {
    const { runtime } = setup({ record: async () => Promise.reject(new Error("db down")) });
    await expect(runtime.record(principal("u1"), { action: "cleanup.save", target: null })).resolves.toBeUndefined();
  });

  it("asks for one more row than a page to know whether more exist", async () => {
    const seen: number[] = [];
    const row = (id: number) => ({ id, atUtcMs: id, actorId: null, actorName: "a", actorKind: "user" as const, action: "cleanup.save" as const, target: null });
    const { runtime } = setup({ list: async (q) => { seen.push(q.limit); return [row(3), row(2), row(1)]; } });
    const page = await runtime.list({});
    expect(seen).toEqual([3]);
    expect(page.entries.map((e) => e.id)).toEqual([3, 2]);
    expect(page.more).toBe(true);
  });
});

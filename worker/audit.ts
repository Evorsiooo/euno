import { SqlAuditLog } from "../platform/adapters/audit";
import type { AuditAction, AuditEntry, AuditLog, AuditQuery, SessionPrincipal } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { AuditRuntime } from "./routes/audit";

const DAY_MS = 86_400_000;
/** Shown for an admin who signed in from another site and so has no local name. */
const OTHER_SITE_NAME = "Signed in from another site";

interface AuditDeps {
  readonly log: AuditLog;
  readonly now: () => number;
  readonly describe: (userId: string) => Promise<{ readonly username: string } | null>;
  readonly settings: () => Promise<{ readonly retentionDays: number; readonly listPageSize: number }>;
}

/** Builds the audit runtime from its parts. Kept apart from the host wiring so tests can use fakes. */
export function makeAuditRuntime(deps: AuditDeps): AuditRuntime {
  return {
    async record(principal: SessionPrincipal, audit: { readonly action: AuditAction; readonly target: string | null }) {
      try {
        const { retentionDays } = await deps.settings();
        const local = principal.userId.startsWith("sso:") ? null : await deps.describe(principal.userId);
        const now = deps.now();
        await deps.log.record(
          {
            atUtcMs: now,
            actorId: local === null ? null : principal.userId,
            actorName: local?.username ?? OTHER_SITE_NAME,
            actorKind: "user",
            action: audit.action,
            target: audit.target,
          },
          now - retentionDays * DAY_MS,
        );
      } catch (error) {
        // The change itself already happened; a failed note must never undo or hide it.
        console.error(JSON.stringify({ event: "audit_record_error", error: error instanceof Error ? error.message : "unknown_error" }));
      }
    },
    async list(query: Omit<AuditQuery, "limit">): Promise<{ readonly entries: readonly AuditEntry[]; readonly more: boolean }> {
      const { listPageSize } = await deps.settings();
      const rows = await deps.log.list({ ...query, limit: listPageSize + 1 });
      return { entries: rows.slice(0, listPageSize), more: rows.length > listPageSize };
    },
  };
}

/** Wires the audit log to the app's own database and settings. Null when no account service exists (nobody can sign in). */
export function createAuditRuntime(services: AppServices, describe: AuditDeps["describe"] | null): AuditRuntime | null {
  if (describe === null) return null;
  return makeAuditRuntime({
    log: new SqlAuditLog(services.usage.database),
    now: () => Date.now(),
    describe,
    settings: async () => {
      try {
        return (await services.settings?.get("audit")) ?? SETTINGS_GROUPS.audit.defaults;
      } catch {
        return SETTINGS_GROUPS.audit.defaults;
      }
    },
  });
}

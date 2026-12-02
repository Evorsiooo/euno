# 0011. No Email Feature

- **Status:** Accepted
- **Date:** 2026-12-02
- **Amends:** [0004](0004-control-plane-concurrency-and-auth.md) decision 4 ("username/email + password")

## Context

ADR 0004 says built-in auth uses "username/email + password". The schema has a nullable, unique `users.email` column (migration `0001_dapper_harry_osborn.sql`; `platform/db/schema.ts`). No code or doc plans password reset, email verification or any sending of email (`audit-docs.md`, C-13), and email sending would need an external service that works differently on each host.

## Decision

- `euno` has **no email feature**: no password reset by email, no email verification, no email notifications.
- Built-in auth is **username + password** (plus the `AuthProvider` hook for external OAuth/OIDC/SSO, unchanged).
- The unused `users.email` column is **not part of the product**. Docs must not describe email as a login or contact field.

## Alternatives & Tradeoffs

- **Add email reset/verification (rejected):** Needs an email provider on every host and adds an outbound dependency (see ADR 0006 on outbound calls).
- **Consequence for account recovery:** Without email reset, recovery is an admin action. The exact recovery flow is not designed here.

## Consequences & Verification

- The column still exists in the schema and migrations. Removing it needs a new migration and a code change; that is **not** done in this docs-only change and is tracked in [`docs/open-questions.md`](../open-questions.md) as follow-up work.
- Any future email feature needs a new ADR.

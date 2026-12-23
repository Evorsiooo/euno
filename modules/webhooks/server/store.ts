import type { Database } from "../../../platform/contracts";
import type { ModuleVault } from "../../serverTypes";
import { EVENTS, type Kind, type WebhookEvent } from "../events";

export const MIGRATIONS = [
  {
    tag: "webhooks/0001_create",
    sql: `CREATE TABLE webhooks_addresses (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('discord', 'json')),
  events_json TEXT NOT NULL,
  secret TEXT NOT NULL,
  last_ok INTEGER,
  last_status INTEGER,
  last_at_utc_ms INTEGER,
  created_at_utc_ms INTEGER NOT NULL
)
--> statement-breakpoint
CREATE TABLE webhooks_outbox (
  id TEXT PRIMARY KEY,
  address_id TEXT NOT NULL,
  event TEXT NOT NULL,
  body TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  next_at_utc_ms INTEGER NOT NULL,
  queued_at_utc_ms INTEGER NOT NULL
)
--> statement-breakpoint
CREATE INDEX webhooks_outbox_due_idx ON webhooks_outbox (next_at_utc_ms)
--> statement-breakpoint
CREATE TABLE webhooks_state (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  at_utc_ms INTEGER NOT NULL
)`,
  },
] as const;

export interface Address {
  readonly id: string;
  readonly url: string;
  readonly kind: Kind;
  readonly events: readonly WebhookEvent[];
  readonly secret: string;
  /** Null until something was sent. */
  readonly lastOk: boolean | null;
  readonly lastStatus: number | null;
  readonly lastAtUtcMs: number | null;
}

type Row = { id: string; url: string; kind: Kind; events: string; secret: string; lastOk: number | null; lastStatus: number | null; lastAt: number | null };

/** The address and signing secret are stored sealed. One that can no longer be opened comes back with an empty address. */
export async function addresses(db: Database, vault: ModuleVault): Promise<readonly Address[]> {
  const { rows } = await db.query<Row>(
    "SELECT id, url, kind, events_json AS events, secret, last_ok AS lastOk, last_status AS lastStatus, last_at_utc_ms AS lastAt FROM webhooks_addresses ORDER BY created_at_utc_ms, id LIMIT 20",
  );
  return Promise.all(rows.map(async (row) => ({
    id: row.id,
    url: (await vault.unseal(row.url)) ?? "",
    kind: row.kind,
    events: (JSON.parse(row.events) as string[]).filter((event): event is WebhookEvent => (EVENTS as readonly string[]).includes(event)),
    secret: (await vault.unseal(row.secret)) ?? "",
    lastOk: row.lastOk === null ? null : row.lastOk === 1,
    lastStatus: row.lastStatus,
    lastAtUtcMs: row.lastAt,
  })));
}

/** False when the station already has `most` addresses. */
export async function addAddress(db: Database, address: { id: string; url: string; kind: Kind; events: readonly WebhookEvent[]; secret: string }, most: number, nowUtcMs: number): Promise<boolean> {
  const { rowsWritten } = await db.execute(
    `INSERT INTO webhooks_addresses (id, url, kind, events_json, secret, created_at_utc_ms)
     SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM webhooks_addresses) < ?`,
    [address.id, address.url, address.kind, JSON.stringify(address.events), address.secret, nowUtcMs, most],
  );
  return rowsWritten > 0;
}

export async function setEvents(db: Database, id: string, events: readonly WebhookEvent[]): Promise<void> {
  await db.execute("UPDATE webhooks_addresses SET events_json = ? WHERE id = ?", [JSON.stringify(events), id]);
}

export async function removeAddress(db: Database, id: string): Promise<void> {
  await db.batch([
    { sql: "DELETE FROM webhooks_outbox WHERE address_id = ?", params: [id] },
    { sql: "DELETE FROM webhooks_addresses WHERE id = ?", params: [id] },
  ]);
}

export async function noteResult(db: Database, id: string, ok: boolean, status: number, nowUtcMs: number): Promise<void> {
  await db.execute("UPDATE webhooks_addresses SET last_ok = ?, last_status = ?, last_at_utc_ms = ? WHERE id = ?", [ok ? 1 : 0, status, nowUtcMs, id]);
}

/** Takes the next look, so requests arriving together cause one. False when it is not due yet. */
export async function claimCheck(db: Database, nowUtcMs: number, everyMs: number): Promise<boolean> {
  const { rowsWritten } = await db.execute(
    `INSERT INTO webhooks_state (name, value, at_utc_ms) VALUES ('check', '', ?)
     ON CONFLICT (name) DO UPDATE SET at_utc_ms = excluded.at_utc_ms WHERE webhooks_state.at_utc_ms <= ?`,
    [nowUtcMs, nowUtcMs - everyMs],
  );
  return rowsWritten > 0;
}

export async function readState(db: Database): Promise<ReadonlyMap<string, string>> {
  const { rows } = await db.query<{ name: string; value: string }>("SELECT name, value FROM webhooks_state WHERE name <> 'check' LIMIT 10");
  return new Map(rows.map((row) => [row.name, row.value]));
}

export async function writeState(db: Database, name: string, value: string, nowUtcMs: number): Promise<void> {
  await db.execute(
    "INSERT INTO webhooks_state (name, value, at_utc_ms) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value, at_utc_ms = excluded.at_utc_ms",
    [name, value, nowUtcMs],
  );
}

/** With nobody to tell, what was seen is forgotten, so a later first address does not get old news. */
export async function forgetState(db: Database): Promise<void> {
  await db.execute("DELETE FROM webhooks_state WHERE name <> 'check'");
}

export type Delivery = {
  readonly id: string;
  readonly addressId: string;
  readonly event: WebhookEvent;
  readonly body: string;
  readonly attempts: number;
  readonly queuedAtUtcMs: number;
};

/** A song that is no longer playing is not news: a newer "Now playing" takes the place of one still waiting. */
export async function queue(db: Database, delivery: Pick<Delivery, "id" | "addressId" | "event" | "body">, nowUtcMs: number): Promise<void> {
  const insert = {
    sql: "INSERT INTO webhooks_outbox (id, address_id, event, body, attempts, next_at_utc_ms, queued_at_utc_ms) VALUES (?, ?, ?, ?, 0, ?, ?)",
    params: [delivery.id, delivery.addressId, delivery.event, delivery.body, nowUtcMs, nowUtcMs],
  };
  const older = { sql: "DELETE FROM webhooks_outbox WHERE address_id = ? AND event = 'track.changed'", params: [delivery.addressId] };
  await db.batch(delivery.event === "track.changed" ? [older, insert] : [insert]);
}

/** What is happening now goes before "a song was added", so a large upload cannot hold it back. */
export async function due(db: Database, nowUtcMs: number, limit: number): Promise<readonly Delivery[]> {
  const { rows } = await db.query<Delivery>(
    `SELECT id, address_id AS addressId, event, body, attempts, queued_at_utc_ms AS queuedAtUtcMs FROM webhooks_outbox
     WHERE next_at_utc_ms <= ? ORDER BY event = 'track.added', next_at_utc_ms, id LIMIT ?`,
    [nowUtcMs, limit],
  );
  return rows;
}

/** Books one try before it is made, so a try that dies still counts and nothing is sent twice at once. */
export async function book(db: Database, id: string, attempts: number, nextAtUtcMs: number): Promise<boolean> {
  const { rowsWritten } = await db.execute("UPDATE webhooks_outbox SET attempts = ? + 1, next_at_utc_ms = ? WHERE id = ? AND attempts = ?", [attempts, nextAtUtcMs, id, attempts]);
  return rowsWritten > 0;
}

export async function postpone(db: Database, id: string, nextAtUtcMs: number): Promise<void> {
  await db.execute("UPDATE webhooks_outbox SET next_at_utc_ms = ? WHERE id = ?", [nextAtUtcMs, id]);
}

export async function done(db: Database, id: string): Promise<void> {
  await db.execute("DELETE FROM webhooks_outbox WHERE id = ?", [id]);
}

/**
 * The look for something new. Euno has no timer (it must run where nothing stays on), so a look follows a request
 * to the station, at most once per `checkSeconds`. It compares what is true now with what it saw last time, so no
 * other part of the app needs to report anything. With nobody using the station, nothing is noticed until someone does.
 */
import { SETTINGS_GROUPS } from "../../../platform/settings";
import type { ModuleContext } from "../../serverTypes";
import { messageFor, milestonesOf, type Happening } from "../events";
import { send, type Fetcher } from "./send";
import { webhooksSettings, type WebhookRules } from "./settings";
import * as store from "./store";

const CHANNEL = "default";
const DAY_MS = 86_400_000;

type Seen = ReadonlyMap<string, string>;
type Noted = { readonly happenings: Happening[]; readonly state: [name: string, value: string][] };

async function songChange(context: ModuleContext, seen: Seen, now: number, noted: Noted): Promise<void> {
  const { rows } = await context.database.query<{ at: number; title: string; artist: string; djName: string | null }>(
    "SELECT started_at_utc_ms AS at, title, artist, dj_name AS djName FROM play_history WHERE channel_id = ? AND is_jingle = 0 AND started_at_utc_ms <= ? ORDER BY started_at_utc_ms DESC LIMIT 1",
    [CHANNEL, now],
  );
  const song = rows[0];
  if (song === undefined || String(song.at) === seen.get("song")) return;
  noted.state.push(["song", String(song.at)]);
  if (seen.has("song")) noted.happenings.push({ event: "track.changed", data: { title: song.title, artist: song.artist } });
}

async function showChange(context: ModuleContext, seen: Seen, noted: Noted): Promise<void> {
  const live = (await context.queue.show(CHANNEL)) === null ? "no" : "yes";
  if (live === seen.get("live")) return;
  noted.state.push(["live", live]);
  if (seen.has("live")) noted.happenings.push({ event: live === "yes" ? "show.started" : "show.ended", data: {} });
}

async function newSongs(context: ModuleContext, rules: WebhookRules, seen: Seen, now: number, noted: Noted): Promise<void> {
  const last = seen.get("added");
  if (last === undefined) {
    noted.state.push(["added", `${now}|`]);
    return;
  }
  const [at = "0", id = ""] = last.split("|");
  const { rows } = await context.database.query<{ id: string; at: number; title: string; artist: string }>(
    `SELECT id, created_at_utc_ms AS at, title, artist FROM tracks
     WHERE is_jingle = 0 AND NOT EXISTS (SELECT 1 FROM playlist_tracks j JOIN playlists p ON p.id = j.playlist_id WHERE j.track_id = tracks.id AND p.jingle_mode = 1)
       AND (created_at_utc_ms > ? OR (created_at_utc_ms = ? AND id > ?)) ORDER BY created_at_utc_ms, id LIMIT ?`,
    [Number(at), Number(at), id, rules.newSongsPerCheck],
  );
  for (const song of rows) noted.happenings.push({ event: "track.added", data: { title: song.title, artist: song.artist } });
  const newest = rows[rows.length - 1];
  if (newest !== undefined) noted.state.push(["added", `${newest.at}|${newest.id}`]);
}

/** The highest milestone reached today that was not announced today. */
async function milestone(context: ModuleContext, rules: WebhookRules, seen: Seen, now: number, noted: Noted): Promise<void> {
  const audience = (await context.signals()).audience;
  if (audience === undefined) return;
  const day = Math.floor(now / DAY_MS);
  const [seenDay, announced] = (seen.get("milestone") ?? "0|0").split("|").map(Number);
  const points = await audience.points(CHANNEL, now - 3_600_000, now);
  const listening = points[points.length - 1]?.listeners ?? 0;
  const reached = milestonesOf(rules.milestones).filter((mark) => mark <= listening).pop() ?? 0;
  if (reached <= (seenDay === day ? (announced ?? 0) : 0)) return;
  noted.state.push(["milestone", `${day}|${reached}`]);
  noted.happenings.push({ event: "listener.milestone", data: { listeners: reached } });
}

/** Queues what happened for every address that asked for it. */
async function announce(context: ModuleContext, addresses: readonly store.Address[], happenings: readonly Happening[], now: number): Promise<void> {
  if (happenings.length === 0) return;
  const { name } = await context.readSettings(SETTINGS_GROUPS.station);
  for (const happening of happenings) {
    for (const address of addresses.filter((each) => each.events.includes(happening.event))) {
      const id = crypto.randomUUID();
      await store.queue(context.database, { id, addressId: address.id, event: happening.event, body: messageFor(address.kind, happening, { id, station: name, atUtcMs: now }) }, now);
    }
  }
}

async function deliver(context: ModuleContext, fetcher: Fetcher, rules: WebhookRules, addresses: readonly store.Address[], random: () => number): Promise<void> {
  for (const delivery of await store.due(context.database, Date.now(), rules.sendsPerCheck)) {
    const now = Date.now();
    const longest = rules.maxRetryWaitMinutes * 60_000;
    const wait = Math.min(longest, rules.retrySeconds * 1_000 * 2 ** delivery.attempts * (1 + random() / 2));
    const address = addresses.find((each) => each.id === delivery.addressId);
    const stale = delivery.event === "track.changed" && now - delivery.queuedAtUtcMs > rules.staleSeconds * 1_000;
    if (address === undefined || address.url === "" || stale) await store.done(context.database, delivery.id);
    else if (await store.book(context.database, delivery.id, delivery.attempts, now + wait)) {
      const sent = await send(fetcher, address, delivery.event, delivery.body, rules.timeoutSeconds * 1_000, now);
      await store.noteResult(context.database, address.id, sent.ok, sent.status, now);
      if (sent.ok || delivery.attempts + 1 >= rules.maxAttempts) await store.done(context.database, delivery.id);
      else if (sent.retryAfterMs > wait) await store.postpone(context.database, delivery.id, now + Math.min(longest, sent.retryAfterMs));
    }
  }
}

/** One look: notice, queue, send. */
export async function check(context: ModuleContext, fetcher: Fetcher, rules: WebhookRules, random: () => number = Math.random): Promise<void> {
  const addresses = await store.addresses(context.database, context.vault);
  if (addresses.length === 0) return store.forgetState(context.database);
  const now = Date.now();
  const seen = await store.readState(context.database);
  const noted: Noted = { happenings: [], state: [] };
  await songChange(context, seen, now, noted);
  await showChange(context, seen, noted);
  await newSongs(context, rules, seen, now, noted);
  await milestone(context, rules, seen, now, noted);
  await announce(context, addresses, noted.happenings, now);
  for (const [name, value] of noted.state) await store.writeState(context.database, name, value, now);
  await deliver(context, fetcher, rules, addresses, random);
}

/** The runner the app calls after requests. It remembers when it last looked, so most requests cost nothing at all. */
export function createChecker(context: ModuleContext, fetcher: Fetcher): () => Promise<void> {
  let notBefore = 0;
  return async () => {
    const now = Date.now();
    if (now < notBefore) return;
    const rules = await context.readSettings(webhooksSettings);
    notBefore = now + rules.checkSeconds * 1_000;
    if (await context.busy({ "db.rows_written": 5 })) return;
    if (await store.claimCheck(context.database, now, rules.checkSeconds * 1_000)) await check(context, fetcher, rules);
  };
}

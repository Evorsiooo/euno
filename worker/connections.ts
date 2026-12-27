/**
 * Accounts at outside services (voice, sign-in, bot check), set up on the website and kept in the app database, their
 * secrets sealed. Each is stored under the names its host values had, so one set of rules reads both, and an older
 * install's host values are copied in once.
 */
import { privateHost } from "../core/net/privateHost";
import { seal, unseal } from "../platform/adapters/storage";
import type { Database } from "../platform/contracts";
import { parseAppConfig, type AppConfig, type ConfigSource } from "./config";
import { createReloading } from "./reloadingApp";
import type { ConnectionField, ConnectionKind, ConnectionsAdmin, ConnectionValues, ConnectionView } from "./routes/connections";

const secret = (name: string, label: string, hint?: string): ConnectionField => ({ name, label, secret: true, ...(hint === undefined ? {} : { hint }) });
const value = (name: string, label: string, hint?: string): ConnectionField => ({ name, label, ...(hint === undefined ? {} : { hint }) });
const optional = (field: ConnectionField): ConnectionField => ({ ...field, optional: true });
const address = (field: ConnectionField): ConnectionField => ({ ...field, address: true });

/** "owner/name", as GitHub writes a repository. */
const REPOSITORY = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;

/** Shortest secret another website may sign visitors in with (the sign-in code refuses a shorter one). */
const MIN_SHARED_SECRET = 32;

export const CONNECTIONS: readonly ConnectionKind[] = [
  {
    id: "voiceCloudflare",
    title: "Cloudflare voice",
    about: "Live voice through a Cloudflare RealtimeKit app with four audio-only presets.",
    sensitive: false,
    fields: [
      value("CLOUDFLARE_VOICE_ACCOUNT_ID", "Account ID"),
      value("CLOUDFLARE_VOICE_APP_ID", "App ID"),
      secret("CLOUDFLARE_VOICE_API_TOKEN", "API token"),
      value("CLOUDFLARE_VOICE_PRESET_HOST", "Preset name for the host"),
      value("CLOUDFLARE_VOICE_PRESET_COHOST", "Preset name for a co-host"),
      value("CLOUDFLARE_VOICE_PRESET_GUEST", "Preset name for a guest"),
      value("CLOUDFLARE_VOICE_PRESET_LISTENER", "Preset name for a listener"),
    ],
  },
  { id: "voiceDaily", title: "Daily voice", about: "Live voice through Daily.", sensitive: false, fields: [secret("DAILY_API_KEY", "API key")] },
  {
    id: "voiceLiveKit",
    title: "LiveKit voice",
    about: "Live voice through LiveKit Cloud.",
    sensitive: false,
    fields: [address(value("LIVEKIT_URL", "Project address", "Starts with wss:// or https://. Type the secret again if you change it.")), value("LIVEKIT_API_KEY", "API key"), secret("LIVEKIT_API_SECRET", "API secret")],
  },
  {
    id: "botCheck",
    title: "Bot check",
    about: "Cloudflare Turnstile keys. They work on any host. Switch the check on under Security below, once saved.",
    sensitive: true,
    fields: [value("TURNSTILE_SITE_KEY", "Site key"), secret("TURNSTILE_SECRET_KEY", "Secret key")],
  },
  {
    id: "stationRepository",
    title: "Your station's repository on GitHub",
    about: "Lets Admin install updates and modules. Off until a key is saved here.",
    sensitive: true,
    fields: [
      value("EUNO_STATION_REPOSITORY", "Repository", "Written as owner/name."),
      secret("EUNO_STATION_KEY", "GitHub key"),
    ],
  },
  {
    id: "signIn",
    title: "Sign in with another account",
    about: "An OAuth or OpenID Connect provider. Register /api/auth/external/callback on this site there as the return address. Give the issuer, or all three addresses.",
    sensitive: true,
    fields: [
      value("OAUTH_CLIENT_ID", "Client ID"),
      optional(secret("OAUTH_CLIENT_SECRET", "Client secret", "Leave empty for a public client.")),
      optional(address(value("OAUTH_ISSUER", "Issuer address"))),
      optional(address(value("OAUTH_AUTHORIZE_URL", "Sign-in address"))),
      optional(address(value("OAUTH_TOKEN_URL", "Token address"))),
      optional(address(value("OAUTH_USERINFO_URL", "User details address"))),
      optional(value("OAUTH_LABEL", "Name on the button")),
      optional(value("OAUTH_ADMIN_VALUES", "Who is an admin", "Values of the role field, separated by commas.")),
      optional(value("OAUTH_DJ_VALUES", "Who is a DJ", "Everyone else is a listener.")),
      optional(value("OAUTH_ROLE_CLAIM", "Role field")),
      optional(value("OAUTH_ID_CLAIM", "Person ID field")),
      optional(value("OAUTH_SCOPES", "Scopes")),
      optional(address(value("OAUTH_REDIRECT_URL", "Return address", "Only when a proxy hides this site's real address."))),
    ],
  },
  {
    id: "siteSignIn",
    title: "Sign-in from your own website",
    about: "Your website signs a short token with this secret, and the station trusts the role in it.",
    sensitive: true,
    fields: [
      secret("CROSS_ORIGIN_SSO_SECRET", "Shared secret", `At least ${MIN_SHARED_SECRET} characters.`),
      optional(value("CROSS_ORIGIN_SSO_ISSUER", "Issuer")),
      optional(value("CROSS_ORIGIN_SSO_AUDIENCE", "Audience")),
    ],
  },
];

type Stored = Readonly<Record<string, string | { readonly sealed: string }>>;

const PREFIX = "connection.";
const IMPORTED = "connections.imported.";

const connectionKind = (id: string): ConnectionKind | null => CONNECTIONS.find((kind) => kind.id === id) ?? null;

async function readStored(database: Database): Promise<ReadonlyMap<string, Stored>> {
  const found = await database.query<{ key: string; value_json: string }>("SELECT key, value_json FROM app_settings WHERE key >= ? AND key < ?", [PREFIX, "connection/"]);
  return new Map(found.rows.map((row) => [row.key.slice(PREFIX.length), JSON.parse(row.value_json) as Stored]));
}

/** Changes whenever a connection is saved or removed, on any copy of the server. */
export async function connectionsRevision(database: Database): Promise<string> {
  const found = await database.query<{ key: string; updated_at_utc_ms: number }>("SELECT key, updated_at_utc_ms FROM app_settings WHERE key >= ? AND key < ? ORDER BY key", [PREFIX, "connection/"]);
  return found.rows.map((row) => `${row.key}@${row.updated_at_utc_ms}`).join(",");
}

/** The stored values, secrets opened. `null` when one of them cannot be. */
async function open(sessionSecret: string, stored: Stored): Promise<ConnectionValues | null> {
  const opened: Record<string, string> = {};
  for (const [name, held] of Object.entries(stored)) {
    const plain = typeof held === "string" ? held : await unseal(sessionSecret, held.sealed);
    if (plain === null) return null;
    opened[name] = plain;
  }
  return opened;
}

/** One service's values as saved on the website, secrets opened; `null` when it is not set up. */
export async function connectionValues(database: Database, sessionSecret: string, id: string): Promise<ConnectionValues | null> {
  const stored = (await readStored(database)).get(id);
  return stored === undefined ? null : open(sessionSecret, stored);
}

type Connected = Pick<AppConfig, "voice" | "crossOriginSso" | "externalSignIn" | "botCheck">;

/** The values one set of rules accepts, or `null`. */
function accepted(values: ConfigSource): AppConfig | null {
  try {
    return parseAppConfig(values);
  } catch {
    return null;
  }
}

/** What is set up on the website, as the app reads it. One that cannot be read is left out, not a failed start. */
export async function connectedConfig(database: Database, sessionSecret: string, log: (detail: string) => void): Promise<Connected> {
  let all: Record<string, string> = {};
  for (const [id, stored] of await readStored(database)) {
    const values = await open(sessionSecret, stored);
    if (values === null || accepted(values) === null) log(`connections: ${id} cannot be read; set it up again on the website`);
    else all = { ...all, ...values };
  }
  const { voice, crossOriginSso, externalSignIn, botCheck } = parseAppConfig(all);
  return { voice, crossOriginSso, externalSignIn, botCheck };
}

async function row(sessionSecret: string, kind: ConnectionKind, values: ConfigSource) {
  const stored: Record<string, string | { sealed: string }> = {};
  for (const field of kind.fields) {
    const text = values[field.name]?.trim() ?? "";
    if (text !== "") stored[field.name] = field.secret === true ? { sealed: await seal(sessionSecret, text) } : text;
  }
  return stored;
}

const write = (kind: ConnectionKind, stored: Stored, now: number) => ({
  sql: "INSERT INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at_utc_ms = excluded.updated_at_utc_ms",
  params: [PREFIX + kind.id, JSON.stringify(stored), now],
});

/** The host values that are still the host's: a half-deleted set of the others must not stop a start. */
export function hostOnly(source: ConfigSource): ConfigSource {
  const names = new Set(CONNECTIONS.flatMap((kind) => kind.fields.map((field) => field.name)));
  return Object.fromEntries(Object.entries(source).filter(([name]) => !names.has(name)));
}

/**
 * Copies an older install's host values once. The mark stays after one is removed on the website, so it does not come
 * back. A failure is only logged: the app must still start, and the next start tries again.
 */
export async function importHostConnections(source: ConfigSource, database: Database, sessionSecret: string, log: (detail: string) => void): Promise<void> {
  for (const kind of CONNECTIONS) {
    const values = Object.fromEntries(kind.fields.flatMap((field) => (source[field.name]?.trim() ? [[field.name, source[field.name]]] : [])));
    if (Object.keys(values).length === 0) continue;
    // A stray label or issuer alone is not a set up service, and must not block a full set added later.
    if (accepted(values) === null || kind.fields.some((field) => field.optional !== true && values[field.name] === undefined)) {
      log(`connections: the host values for "${kind.title}" are incomplete or not valid, so they are not used; set it up on the website`);
      continue;
    }
    try {
      const mark = IMPORTED + kind.id;
      if ((await database.query("SELECT key FROM app_settings WHERE key = ?", [mark])).rows.length > 0) continue;
      const now = Date.now();
      await database.batch([write(kind, await row(sessionSecret, kind, values), now), { sql: "INSERT OR IGNORE INTO app_settings (key, value_json, updated_at_utc_ms) VALUES (?, ?, ?)", params: [mark, "true", now] }]);
      log(`connections: "${kind.title}" from the host settings is now set up on the website; those settings can be deleted`);
    } catch (error) {
      log(`connections: copying "${kind.title}" from the host settings failed: ${error instanceof Error ? error.message : "unknown_error"}`);
    }
  }
}

/** Typed on the website, so held to public addresses: the server is made to call some of them. */
function publicAddress(text: string): boolean {
  const url = URL.canParse(text) ? new URL(text) : null;
  return url !== null && (url.protocol === "https:" || url.protocol === "wss:") && !privateHost(url.hostname) && url.username === "" && url.password === "";
}

/** One box as it would be stored: `""` for nothing, `null` when it cannot be taken. */
function box(field: ConnectionField, before: string, typed: string): string | null {
  const text = typed === "" && field.secret === true ? before : typed;
  if (text === "") return field.optional === true ? "" : null;
  if (field.address === true && text !== before && !publicAddress(text)) return null;
  if (field.name === "EUNO_STATION_REPOSITORY" && !REPOSITORY.test(text)) return null;
  return field.name === "CROSS_ORIGIN_SSO_SECRET" && text.length < MIN_SHARED_SECRET ? null : text;
}

/** A kept secret is only ever sent where it was typed for: a new address needs it typed again. */
function movedWithoutSecret(kind: ConnectionKind, before: ConnectionValues, typed: ConnectionValues): boolean {
  const moved = kind.fields.some((field) => field.address === true && (typed[field.name]?.trim() ?? "") !== (before[field.name] ?? ""));
  return moved && kind.fields.some((field) => field.secret === true && before[field.name] !== undefined && (typed[field.name]?.trim() ?? "") === "");
}

/** What would be stored: an empty secret box keeps the secret there is; any other empty box clears its value. */
function merged(kind: ConnectionKind, before: ConnectionValues, typed: ConnectionValues): ConnectionValues | null {
  if (movedWithoutSecret(kind, before, typed)) return null;
  const next: Record<string, string> = {};
  for (const field of kind.fields) {
    const text = box(field, before[field.name] ?? "", typed[field.name]?.trim() ?? "");
    if (text === null) return null;
    if (text !== "") next[field.name] = text;
  }
  return accepted(next) === null ? null : next;
}

export function makeConnectionsAdmin(database: Database, sessionSecret: string, changed: () => void): ConnectionsAdmin {
  return {
    sensitive: (id) => connectionKind(id)?.sensitive ?? null,
    async list() {
      const stored = await readStored(database);
      return Promise.all(
        CONNECTIONS.map(async (kind): Promise<ConnectionView> => {
          const held = stored.get(kind.id);
          const values = held === undefined ? {} : await open(sessionSecret, held);
          return {
            id: kind.id,
            title: kind.title,
            about: kind.about,
            sensitive: kind.sensitive,
            configured: held !== undefined,
            readable: values !== null,
            fields: kind.fields.map((field) => {
              const plain = held?.[field.name];
              const { name, label, hint } = field;
              return { name, label, ...(hint === undefined ? {} : { hint }), secret: field.secret === true, optional: field.optional === true, set: plain !== undefined, value: typeof plain === "string" ? plain : "" };
            }),
          };
        }),
      );
    },
    async save(id, typed) {
      const kind = connectionKind(id);
      if (kind === null) return "not_found";
      const held = (await readStored(database)).get(id);
      const before = held === undefined ? {} : ((await open(sessionSecret, held)) ?? {});
      const next = merged(kind, before, typed);
      if (next === null) return "invalid";
      await database.batch([write(kind, await row(sessionSecret, kind, next), Date.now())]);
      changed();
      return "saved";
    },
    async remove(id) {
      const kind = connectionKind(id);
      if (kind === null) return "not_found";
      await database.execute("DELETE FROM app_settings WHERE key = ?", [PREFIX + kind.id]);
      changed();
      return "removed";
    },
  };
}

export interface HostAppOptions<App> {
  /** The host's checked settings, secrets filled in. */
  readonly config: AppConfig;
  readonly database: Database;
  readonly checkEveryMs: () => Promise<number>;
  readonly log: (detail: string) => void;
  /** Builds the services and the app for one set of connections. `changed` is what a save calls. */
  readonly assemble: (config: AppConfig, changed: () => void) => App;
}

/**
 * Every host's app: what the website has set up, over the host's own settings. Older host values are copied to the
 * website first, and are not read after that.
 */
export async function createConnectedApp<App>(source: ConfigSource, options: HostAppOptions<App>) {
  const { config, database, log, assemble } = options;
  const sessionSecret = config.session.secret ?? "";
  await importHostConnections(source, database, sessionSecret, log);
  let changed: () => void = () => undefined;
  const reloading = await createReloading<App>({
    checkEveryMs: options.checkEveryMs,
    log,
    revision: () => connectionsRevision(database),
    build: async () => {
      // Read first: a change that lands while building is seen by the next check.
      const revision = await connectionsRevision(database);
      const connected = await connectedConfig(database, sessionSecret, log);
      return { revision, app: assemble({ ...config, ...connected }, () => changed()) };
    },
  });
  changed = () => reloading.changed();
  return reloading;
}

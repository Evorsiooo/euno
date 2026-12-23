import { logError } from "./http/log";
import { createTargetUsedBytes, seal, SqlStorageTargetStore, unseal } from "../platform/adapters/storage";
import type { ObjectStorage, StorageTargetId, StorageTargetStore } from "../platform/contracts";
import { SETTINGS_GROUPS } from "../platform/settings";
import type { AppServices } from "./app";
import type { NewStorage, StorageAdminRuntime, StorageChange } from "./routes/storage";

const BODY = "ok";
const TYPE = "text/plain";

interface StorageAdminDeps {
  /** Null when the host has no storage at all. */
  readonly storage: ObjectStorage | null;
  /** The storages added from the page. */
  readonly added: StorageTargetStore;
  /** The session secret, which seals the keys. `null` when the host has none: nothing can be added then. */
  readonly secret: string | null;
  readonly maxAdded: () => Promise<number>;
  readonly now: () => number;
  readonly usedBytes: (targetId: StorageTargetId) => Promise<number>;
  readonly fetchFn: (url: string, init: RequestInit) => Promise<Response>;
  readonly newId: () => string;
  readonly log: (detail: string) => void;
}

/** Private, loopback, link-local, shared and multicast IPv4 ranges, as [first number, second from, second to]. */
const PRIVATE_IPV4: readonly (readonly [number, number, number])[] = [
  [0, 0, 255], [10, 0, 255], [100, 64, 127], [127, 0, 255], [169, 254, 254], [172, 16, 31], [192, 168, 168], [198, 18, 19],
];

function privateIpv4(host: string): boolean {
  const [a = 0, b = 0] = host.split(".").map(Number);
  return a >= 224 || PRIVATE_IPV4.some(([first, from, to]) => a === first && b >= from && b <= to);
}

/** A host name that points at this machine or a private network. Only what the address itself says: names are not looked up. */
export function privateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  // An IPv6 address is accepted only from the public range, 2000::/3.
  if (host.startsWith("[")) return !/^\[[23][0-9a-f]{3}:/.test(host);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return privateIpv4(host);
  return !host.includes(".") || /\.(localhost|local|internal|home\.arpa)$/.test(host);
}

/** A web address the server may be told to call: public `https` only, with nothing secret or odd in it. */
function secureAddress(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !privateHost(url.hostname) && url.username === "" && url.password === "" && url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}

async function addStorage(deps: StorageAdminDeps, input: NewStorage): Promise<"added" | "invalid" | "limit"> {
  const sealer = deps.secret;
  if (sealer === null) return "invalid";
  if (!secureAddress(input.endpointUrl) || !secureAddress(input.publicUrl) || /[/\\?#]/.test(input.bucket)) return "invalid";
  const rows = await deps.added.list();
  if (rows.length >= (await deps.maxAdded())) return "limit";
  const { publicUrl, secretAccessKey, ...rest } = input;
  await deps.added.add(
    // A later one fills up after the earlier ones.
    { ...rest, id: `added-${deps.newId()}`, publicBaseUrl: publicUrl, secretSealed: await seal(sealer, secretAccessKey), priority: rows.reduce((top, row) => Math.max(top, row.priority), 0) + 1, enabled: true },
    deps.now(),
  );
  return "added";
}

async function changeStorage(deps: StorageAdminDeps, targetId: string, change: StorageChange): Promise<"changed" | "invalid" | "not_found"> {
  const { secretAccessKey, accessKeyId, name, enabled, softCapBytes } = change;
  // Both halves of a key, or neither.
  if ((secretAccessKey === undefined) !== (accessKeyId === undefined)) return "invalid";
  const sealer = deps.secret;
  if (secretAccessKey !== undefined && sealer === null) return "invalid";
  const found = await deps.added.change(targetId, {
    ...(name === undefined ? {} : { name }),
    ...(enabled === undefined ? {} : { enabled }),
    ...(softCapBytes === undefined ? {} : { softCapBytes }),
    ...(secretAccessKey === undefined || accessKeyId === undefined || sealer === null ? {} : { accessKeyId, secretSealed: await seal(sealer, secretAccessKey) }),
  });
  return found ? "changed" : "not_found";
}

export function makeStorageAdmin(deps: StorageAdminDeps): StorageAdminRuntime {
  async function reach(storage: ObjectStorage, targetId: string): Promise<boolean> {
    const key = `checks/${deps.newId()}`;
    const link = await storage.createPresignedPut({ targetId, key, contentType: TYPE, maxBytes: BODY.length, expiresInSeconds: 60, ifNoneMatchStar: false });
    const sent = await deps.fetchFn(link.uploadUrl, { method: "PUT", headers: { "content-type": TYPE }, body: BODY });
    if (!sent.ok) return false;
    const found = await storage.head(targetId, key);
    await storage.delete(targetId, key);
    return found !== null;
  }

  return {
    async list() {
      const targets = (await deps.storage?.listTargets()) ?? [];
      const rows = await deps.added.list();
      const added = new Set(rows.map((row) => row.id));
      const installed = await Promise.all(
        targets
          .filter((target) => !added.has(target.targetId))
          .map(async (target) => ({ id: target.targetId, name: null, usable: true, provider: target.provider, enabled: target.enabled, softCapBytes: target.softCapBytes, usedBytes: await deps.usedBytes(target.targetId) })),
      );
      // Added ones come from their own rows, so one whose key cannot be opened is still shown.
      const others = await Promise.all(
        rows.map(async (row) => ({ id: row.id, name: row.name, usable: deps.secret !== null && (await unseal(deps.secret, row.secretSealed)) !== null, provider: "s3", enabled: row.enabled, softCapBytes: row.softCapBytes, usedBytes: await deps.usedBytes(row.id) })),
      );
      return [...installed, ...others];
    },
    // Each change is read back at once here; other instances see it when their kept list runs out.
    add: (input) => addStorage(deps, input).finally(() => deps.storage?.refresh?.(true)),
    change: (targetId, change) => changeStorage(deps, targetId, change).finally(() => deps.storage?.refresh?.(true)),
    remove: (targetId) => deps.added.remove(targetId).finally(() => deps.storage?.refresh?.(true)),
    async test(targetId) {
      const storage = deps.storage;
      await storage?.refresh?.(true);
      if (storage === null || !(await storage.listTargets()).some((target) => target.targetId === targetId)) return "not_found";
      try {
        return (await reach(storage, targetId)) ? "ok" : "failed";
      } catch (error) {
        deps.log(`storage: connection test failed: ${error instanceof Error ? error.message : "unknown_error"}`);
        return "failed";
      }
    },
  };
}

export function createStorageAdmin(services: AppServices, secret: string | null): StorageAdminRuntime {
  return makeStorageAdmin({
    storage: services.storage ?? null,
    added: new SqlStorageTargetStore(services.usage.database),
    secret,
    maxAdded: async () => (await services.settings?.get("storage"))?.maxAddedTargets ?? SETTINGS_GROUPS.storage.defaults.maxAddedTargets,
    now: () => Date.now(),
    usedBytes: createTargetUsedBytes(services.usage.database),
    fetchFn: (url, init) => fetch(url, { ...init, redirect: "manual" }),
    newId: () => crypto.randomUUID(),
    log: (detail) => logError("storage_error", detail),
  });
}

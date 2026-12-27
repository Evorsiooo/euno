import { MEDIA_PATH } from "../../platform/adapters/disk";
import { NODE_PROVIDER } from "../../platform/adapters/usage";
import { serve, type HttpBindings, type Http2Bindings } from "@hono/node-server";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ConfigError } from "../../worker/config";
import { visitorAddress } from "./clientAddress";
import { withPages } from "./pages";
import { CLIENT_ADDRESS_HEADER, buildNodeRuntime } from "./runtime";

/**
 * Node entry point: `node` runs this file (the Dockerfile does). It only reads the process
 * settings, starts the shared app on a port and stops cleanly on a signal.
 *
 * Settings beyond the shared ones (`worker/config.ts`):
 * `PORT` (default 8080), `DATABASE_URL` (default a local file; the schema is created and migrated at start), `DATABASE_AUTH_TOKEN`,
 * `CLIENT_ADDRESS_HEADER` (the name of a header your own proxy sets with the visitor's address;
 * without it the connection's address is used), `MEDIA_DIR`, `PUBLIC_URL`, `INSTANCE_COUNT` (see `storage.ts`) and
 * `REQUEST_TIMEOUT_SECONDS` (default 900).
 */
const DEFAULT_PORT = 8080;
/** How long one request, an upload included, may take to arrive. Node's own limit (300 s) is short for a long track on a slow line. */
const DEFAULT_REQUEST_TIMEOUT_SECONDS = 900;
/** How long to wait for requests in flight after a stop signal. A shutdown detail, not a station setting. */
const SHUTDOWN_WAIT_MS = 8_000;
/** `scripts/serve.mjs` starts the server again when it stops with this. */
const RESTART_EXIT_CODE = 75;

function readPort(value: string | undefined): number {
  if (value === undefined || value.trim().length === 0) {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!/^\d+$/.test(value.trim()) || port < 1 || port > 65_535) {
    throw new ConfigError("PORT must be a whole number from 1 to 65535");
  }
  return port;
}

function readRequestTimeoutMs(value: string | undefined): number {
  const seconds = Number(value?.trim() || DEFAULT_REQUEST_TIMEOUT_SECONDS);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 86_400) {
    throw new ConfigError("REQUEST_TIMEOUT_SECONDS must be a whole number from 1 to 86400");
  }
  return seconds * 1_000;
}

async function main(): Promise<void> {
  const source = process.env;
  const port = readPort(source.PORT);
  const requestTimeout = readRequestTimeoutMs(source.REQUEST_TIMEOUT_SECONDS);
  const trustedHeader = source.CLIENT_ADDRESS_HEADER?.trim().toLowerCase() || null;
  // Set once the server is listening; an install asks to be started again through it.
  let restart: () => void = () => undefined;
  const runtime = await buildNodeRuntime(source, { restart: () => restart() });
  // The built pages sit beside the bundle: `dist/node/server.mjs` and `dist/client/`.
  const webRoot = fileURLToPath(new URL("../client/", import.meta.url));
  if (!existsSync(webRoot)) console.error("euno: web pages not found, serving the API only (run the full build)");
  const media = runtime.media;
  const pages = withPages(webRoot, (request) => runtime.app.fetch(request));
  const handle = (request: Request) =>
    media !== null && new URL(request.url).pathname.startsWith(`${MEDIA_PATH}/`) ? media(request) : pages(request);
  const server = serve(
    {
      port,
      serverOptions: { requestTimeout },
      fetch: async (request, env: HttpBindings | Http2Bindings) => {
        const headers = new Headers(request.headers);
        headers.set(CLIENT_ADDRESS_HEADER, visitorAddress(request.headers, env.incoming.socket, trustedHeader));
        const response = await handle(new Request(request, { headers }));
        runtime.services.usage.recorder.recordUsage("http.requests", NODE_PROVIDER, 1);
        // No background timer: counters are written when a request finishes and the admin's interval has passed.
        runtime.services.usage.recorder.flushIfDue().catch(() => undefined);
        return response;
      },
    },
    (info) => console.error(`euno: listening on port ${info.port}`),
  );
  let stopping = false;
  const stop = (code = 0): void => {
    if (stopping) {
      return;
    }
    stopping = true;
    // Do not wait forever for open connections: a container manager kills the process soon after the signal.
    const forced = setTimeout(() => process.exit(code === 0 ? 1 : code), SHUTDOWN_WAIT_MS);
    forced.unref();
    server.close(() => {
      runtime.close().then(
        () => process.exit(code),
        () => process.exit(1),
      );
    });
  };
  const stopNow = (): void => stop();
  process.on("SIGTERM", stopNow);
  process.on("SIGINT", stopNow);
  restart = () => stop(RESTART_EXIT_CODE);
}

try {
  await main();
} catch (error) {
  // The plain message names the setting; it goes to the server log only.
  console.error(`euno: cannot start: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
}

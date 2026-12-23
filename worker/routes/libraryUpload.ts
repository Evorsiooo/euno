import { hasPermission, type FinishItem, type FinishResult, type StartFile, type StartResult } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";
import { finishSchema, startSchema } from "../http/uploadSchemas";

export type { FinishItem, FinishResult, StartFile, StartResult };

/** What the upload routes need from the host (built in `worker/libraryUpload.ts`). */
export interface UploadRuntime {
  readonly settings: () => Promise<{
    readonly maxTagLength: number;
    readonly maxFilesPerRequest: number;
    readonly maxUploadBytes: number;
    readonly maxTrackMs: number;
    readonly uploadLinkSeconds: number;
    readonly rowsPerUpload: number;
    readonly requestsPerUpload: number;
  }>;
  /** Reserves an upload per new file. Never throws: a failure refuses the files as unavailable. */
  start(userId: string, files: readonly StartFile[]): Promise<readonly StartResult[]>;
  /** Checks each stored file and turns it into a track. Never throws. */
  finish(userId: string, items: readonly FinishItem[]): Promise<readonly FinishResult[]>;
}

export interface UploadRouteServices<TBindings> {
  readonly resolveUpload?: (bindings: TBindings) => UploadRuntime | null;
}

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/**
 * The upload routes (ADR 0002): `start` reserves a write-once link per new file, the browser sends the bytes straight to
 * storage, `finish` checks each stored file and adds it as a track. Admin only, never cached.
 */
export function createLibraryUploadRoutes<TBindings>(services?: UploadRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const upload = (bindings: TBindings) => services?.resolveUpload?.(bindings) ?? null;
  const unavailable = () => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  const invalid = () => noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
  const allowed = ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "library:write");
  return [
    defineRoute({
      method: "POST",
      path: "/api/admin/library/upload/start",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.upload"),
      inputSchema: startSchema,
      handler: async ({ bindings, principal, input }) => {
        const runtime = upload(bindings);
        if (runtime === null || principal === null) return unavailable();
        const { maxFilesPerRequest } = await runtime.settings();
        if (input.files.length > maxFilesPerRequest) return invalid();
        return noStore(
          Response.json({
            ok: true,
            files: await runtime.start(principal.userId, input.files),
          }),
        );
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/library/upload/finish",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.library.upload"),
      inputSchema: finishSchema,
      audit: ({ input }) => ({
        action: "library.upload_finish",
        target: String(input.items.length),
      }),
      handler: async ({ bindings, principal, input }) => {
        const runtime = upload(bindings);
        if (runtime === null || principal === null) return unavailable();
        const { maxFilesPerRequest } = await runtime.settings();
        if (input.items.length > maxFilesPerRequest) return invalid();
        return noStore(
          Response.json({
            ok: true,
            items: await runtime.finish(principal.userId, input.items),
          }),
        );
      },
    }),
  ];
}

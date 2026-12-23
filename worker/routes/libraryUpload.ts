import { z } from "zod";
import { SHA256_HEX } from "../../core";
import { hasPermission } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export interface StartFile {
  readonly hash: string;
  readonly bytes: number;
  readonly kind: "mp3" | "m4a";
}

export type StartResult =
  | { readonly hash: string; readonly status: "exists" }
  | {
      readonly hash: string;
      readonly status: "upload";
      readonly uploadId: string;
      readonly uploadUrl: string;
      readonly contentType: string;
      readonly expiresAtUtcMs: number;
    }
  | {
      readonly hash: string;
      readonly status: "refused";
      readonly reason: "too_big" | "storage_full" | "busy" | "invalid" | "duplicate" | "unavailable";
    };

export interface FinishItem {
  readonly uploadId: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly durationMs: number;
  readonly bpm: number | null;
  readonly energy: number | null;
  readonly camelotKey: string | null;
  readonly beatOffsetMs: number | null;
  readonly integratedLufs: number | null;
  readonly cues: {
    readonly startMs: number | null;
    readonly introMs: number | null;
    readonly outroMs: number | null;
    readonly endMs: number | null;
  };
  readonly isJingle: boolean;
  readonly allowLoopMix: boolean;
}

export type FinishResult =
  | {
      readonly uploadId: string;
      readonly status: "added";
      readonly trackId: string;
    }
  | {
      readonly uploadId: string;
      readonly status: "failed";
      readonly reason: "not_found" | "invalid" | "missing" | "size" | "format" | "retry";
    };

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

const OUTER_MAX_FILES = 500;
const nullableCue = z.number().int().min(0).nullable();
const startSchema = z
  .object({
    files: z
      .array(
        z
          .object({
            hash: z.string().regex(SHA256_HEX),
            bytes: z.number().int().min(1),
            kind: z.enum(["mp3", "m4a"]),
          })
          .strict(),
      )
      .min(1)
      .max(OUTER_MAX_FILES),
  })
  .strict();
const finishSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            uploadId: z.string().regex(/^[0-9a-f-]{36}$/),
            title: z.string().max(5_000),
            artist: z.string().max(5_000),
            album: z.string().max(5_000),
            durationMs: z.number().int(),
            bpm: z.number().nullable(),
            energy: z.number().nullable(),
            camelotKey: z.string().max(8).nullable(),
            beatOffsetMs: z.number().int().nullable(),
            integratedLufs: z.number().nullable(),
            cues: z
              .object({
                startMs: nullableCue,
                introMs: nullableCue,
                outroMs: nullableCue,
                endMs: nullableCue,
              })
              .strict(),
            isJingle: z.boolean(),
            allowLoopMix: z.boolean(),
          })
          .strict(),
      )
      .min(1)
      .max(OUTER_MAX_FILES),
  })
  .strict();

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

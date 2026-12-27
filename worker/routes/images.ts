import { z } from "zod";
import { SHA256_HEX } from "../../core";
import { hasPermission, type Permission, type PictureOwnerKind, type SessionPrincipal } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import { routeRateLimit } from "./rateLimitSeed";

export type PictureStart =
  | { readonly status: "stored" }
  | { readonly status: "upload"; readonly uploadId: string; readonly uploadUrl: string; readonly contentType: string }
  | { readonly status: "refused"; readonly reason: "too_big" | "storage_full" | "busy" | "unavailable" };

export interface PictureAttach {
  readonly ownerKind: PictureOwnerKind;
  readonly ownerId: string;
  readonly hash: string;
  readonly uploadId?: string | undefined;
}

export type PictureResult =
  | { readonly status: "done"; readonly url: string | null }
  | { readonly status: "failed"; readonly reason: "not_found" | "missing" | "size" | "format" | "retry" };

/** What the picture routes need from the host (built in `worker/images.ts`). */
export interface ImageRuntime {
  /** Reserves an upload, or says the same picture is stored already. Never throws. */
  start(userId: string, file: { readonly ownerKind: PictureOwnerKind; readonly hash: string; readonly bytes: number; readonly contentType: string }): Promise<PictureStart>;
  /** Checks the stored file and shows it for the owner, replacing any older one. Never throws. */
  attach(userId: string, input: PictureAttach): Promise<PictureResult>;
  remove(ownerKind: PictureOwnerKind, ownerId: string): Promise<PictureResult>;
  /** The public address of each owner's picture; an owner without one is absent. */
  urls(ownerKind: PictureOwnerKind, ownerIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export interface ImageRouteServices<TBindings> {
  readonly resolveImages?: (bindings: TBindings) => ImageRuntime | null;
}

/** Who may change whose picture. */
const NEEDS: Readonly<Record<Exclude<PictureOwnerKind, "avatar">, Permission>> = {
  show: "schedule:write",
  station_logo: "admin:danger",
  track_cover: "library:write",
};
const KINDS = ["show", "station_logo", "track_cover", "avatar"] as const;

const ownerIdSchema = z.string().regex(/^[0-9a-z-]{1,64}$/);
const hashSchema = z.string().regex(SHA256_HEX);
const startSchema = z.object({ ownerKind: z.enum(KINDS), hash: hashSchema, bytes: z.number().int().min(1), contentType: z.enum(["image/png", "image/jpeg", "image/webp"]) }).strict();
const attachSchema = z.object({ ownerKind: z.enum(KINDS), ownerId: ownerIdSchema, hash: hashSchema, uploadId: z.string().regex(/^[0-9a-f-]{36}$/).optional() }).strict();
const removeSchema = z.object({ ownerKind: z.enum(KINDS), ownerId: ownerIdSchema }).strict();

function noStore(response: Response): Response {
  response.headers.set("cache-control", "no-store");
  return response;
}

/** A profile picture is the signed-in person's own, never anyone else's. A sign-in from another site has no account here. */
const allowed = ({ principal, input }: { readonly principal: SessionPrincipal | null; readonly input: { readonly ownerKind: PictureOwnerKind; readonly ownerId?: string } }) => {
  if (input.ownerKind !== "avatar") return hasPermission(principal, NEEDS[input.ownerKind]);
  return principal !== null && !principal.userId.startsWith("sso:") && (input.ownerId === undefined || input.ownerId === principal.userId);
};

function answer(result: PictureResult): Response {
  if (result.status === "done") return noStore(Response.json({ ok: true, url: result.url }));
  if (result.reason === "not_found") return noStore(jsonError(404, "NOT_FOUND", "Not found"));
  if (result.reason === "retry") return noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  return noStore(jsonError(400, "INVALID_INPUT", "Invalid request parameters"));
}

/** The picture routes (ADR 0002): reserve an upload, attach the stored file to its owner, take it away again. */
export function createImageRoutes<TBindings>(services?: ImageRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const images = (bindings: TBindings) => services?.resolveImages?.(bindings) ?? null;
  const unavailable = () => noStore(jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable"));
  return [
    defineRoute({
      method: "POST",
      path: "/api/admin/images/start",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.images.upload"),
      inputSchema: startSchema,
      handler: async ({ bindings, principal, input }) => {
        const runtime = images(bindings);
        if (runtime === null || principal === null) return unavailable();
        return noStore(Response.json({ ok: true, ...(await runtime.start(principal.userId, input)) }));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/images/attach",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.images.upload"),
      inputSchema: attachSchema,
      audit: ({ input }) => ({ action: "picture.set", target: `${input.ownerKind}:${input.ownerId}` }),
      handler: async ({ bindings, principal, input }) => {
        const runtime = images(bindings);
        if (runtime === null || principal === null) return unavailable();
        return answer(await runtime.attach(principal.userId, input));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/images/remove",
      auth: { mode: "required" },
      authorize: allowed,
      rateLimit: routeRateLimit("admin.images.upload"),
      inputSchema: removeSchema,
      audit: ({ input }) => ({ action: "picture.remove", target: `${input.ownerKind}:${input.ownerId}` }),
      handler: async ({ bindings, input }) => {
        const runtime = images(bindings);
        if (runtime === null) return unavailable();
        return answer(await runtime.remove(input.ownerKind, input.ownerId));
      },
    }),
  ];
}

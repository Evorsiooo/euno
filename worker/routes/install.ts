import { z } from "zod";
import { checkModuleFiles, type ModuleLimits } from "../../core/install/moduleFiles";
import { parseSemver } from "../../core/updates/semver";
import { hasPermission, type SessionPrincipal } from "../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../http/defineRoute";
import type { Installer } from "../../core/install/installer";
import type { InstallJob } from "../../core/install/job";
import { routeRateLimit } from "./rateLimitSeed";

export interface InstallRuntime {
  /** Null when installs are not set up: that is how they are off. */
  installer(): Promise<Installer | null>;
  /** The signed-in person's own password, asked for every install. */
  confirmPassword(userId: string, password: string): Promise<boolean>;
  /** The newer release the Updates page shows, and where it is from; `null` when there is none. */
  update(): Promise<{ readonly version: string; readonly repository: string } | null>;
  limits(): Promise<ModuleLimits & { readonly pollSeconds: number }>;
  /** Sees that an unfinished install goes on with no page open. */
  carryOn(job: InstallJob | null): Promise<void>;
}

export interface InstallRouteServices<TBindings> {
  readonly resolveInstall?: (bindings: TBindings) => InstallRuntime | null;
}

const textOf = (content: string): string => new TextDecoder().decode(Uint8Array.from(atob(content), (c) => c.charCodeAt(0)));

const password = z.string().max(1_000);
const updateSchema = z.object({ currentPassword: password, version: z.string().max(100).refine((v) => parseSemver(v) !== null), repository: z.string().max(201) }).strict();
const moduleSchema = z
  .object({
    currentPassword: password,
    folder: z.string().max(100),
    files: z.array(z.object({ path: z.string().max(300), content: z.string() }).strict()).max(500),
  })
  .strict();

const noStore = { headers: { "cache-control": "no-store" } };
const answer = (body: Record<string, unknown>): Response => Response.json({ ok: true, ...body }, noStore);
const unavailable = (): Response => jsonError(503, "SERVICE_UNAVAILABLE", "Service unavailable");

const MODULE_PROBLEMS = {
  name: "Choose the module's own folder. Its name is the module's id.",
  files: "That folder has files that cannot be added, or too many.",
  size: "That folder is too large.",
  manifest: "That folder is not a module: it has no manifest.ts file.",
} as const;

/** Updates and module installs from Admin. Admins only; starting one asks for the password again. */
export function createInstallRoutes<TBindings>(services?: InstallRouteServices<TBindings>): readonly RegisteredRoute<TBindings>[] {
  const admin = { auth: { mode: "required" }, authorize: ({ principal }: { principal: SessionPrincipal | null }) => hasPermission(principal, "admin:danger") } as const;

  /** The installer for a new install, once the password is right; otherwise the answer to give. */
  async function allowed(bindings: TBindings, principal: SessionPrincipal | null, typed: string): Promise<{ installer: Installer; runtime: InstallRuntime } | Response> {
    const runtime = services?.resolveInstall?.(bindings) ?? null;
    const installer = runtime === null ? null : await runtime.installer();
    if (runtime === null || installer === null) return unavailable();
    if (principal === null || !(await runtime.confirmPassword(principal.userId, typed))) {
      return jsonError(403, "PASSWORD_REQUIRED", "Check your password and try again.");
    }
    return { installer, runtime };
  }

  const started = async (runtime: InstallRuntime, job: Awaited<ReturnType<Installer["startModule"]>>): Promise<Response> => {
    if (job === "busy") return jsonError(409, "BUSY", "Another install is still going.");
    await runtime.carryOn(job);
    return answer({ job });
  };

  /** Reads, and the small steps an open screen asks for. */
  async function withInstaller(bindings: TBindings, run: (installer: Installer | null, runtime: InstallRuntime) => Promise<Record<string, unknown>>): Promise<Response> {
    const runtime = services?.resolveInstall?.(bindings) ?? null;
    return runtime === null ? unavailable() : answer(await run(await runtime.installer(), runtime));
  }

  return [
    defineRoute({
      method: "GET",
      path: "/api/admin/install",
      ...admin,
      rateLimit: routeRateLimit("admin.install.read"),
      inputSchema: z.object({ check: z.literal("1").optional() }),
      handler: ({ bindings, input }) =>
        withInstaller(bindings, async (installer, runtime) => ({
          kind: installer?.kind ?? null,
          job: (await installer?.job()) ?? null,
          limits: await runtime.limits(),
          // Asked only when the page wants it: it calls out.
          ready: input.check === "1" && installer !== null ? await installer.check() : null,
        })),
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/install/update",
      ...admin,
      rateLimit: routeRateLimit("admin.install.write"),
      inputSchema: updateSchema,
      audit: ({ input }) => ({ action: "install.update", target: input.version }),
      handler: async ({ bindings, principal, input }) => {
        const ok = await allowed(bindings, principal, input.currentPassword);
        if (ok instanceof Response) return ok;
        const offered = await ok.runtime.update();
        // Only what the page showed is installed: the newest release, from the place it named.
        // No answer from the release check is not a change.
        if (offered === null) return jsonError(409, "UNCHECKED", "Could not check for updates right now.");
        if (offered.version !== input.version || offered.repository !== input.repository) {
          return jsonError(409, "CHANGED", "The update changed. Reload the page.");
        }
        return started(ok.runtime, await ok.installer.startUpdate(offered));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/install/module",
      ...admin,
      rateLimit: routeRateLimit("admin.install.write"),
      inputSchema: moduleSchema,
      // Room for the files as base64, with their names.
      bodyLimit: async (bindings, principal) => {
        const limits = hasPermission(principal, "admin:danger") ? await services?.resolveInstall?.(bindings)?.limits() : undefined;
        return limits === undefined ? 0 : Math.ceil((limits.maxBytes * 4) / 3) + limits.maxFiles * 400 + 4_096;
      },
      audit: ({ input }) => ({ action: "install.module", target: input.folder.slice(0, 40) }),
      handler: async ({ bindings, principal, input }) => {
        const ok = await allowed(bindings, principal, input.currentPassword);
        if (ok instanceof Response) return ok;
        const module = checkModuleFiles(input.folder, input.files, await ok.runtime.limits(), textOf);
        if (typeof module === "string") return jsonError(400, "INVALID_INPUT", MODULE_PROBLEMS[module]);
        return started(ok.runtime, await ok.installer.startModule(module));
      },
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/install/step",
      ...admin,
      rateLimit: routeRateLimit("admin.install.step"),
      inputSchema: z.object({}),
      handler: ({ bindings }) =>
        withInstaller(bindings, async (installer, runtime) => {
          const job = (await installer?.step()) ?? null;
          // Also picks up an install whose timer was lost, for example by a server restart.
          await runtime.carryOn(job);
          return { job };
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/api/admin/install/cancel",
      ...admin,
      rateLimit: routeRateLimit("admin.install.write"),
      inputSchema: z.object({}),
      handler: ({ bindings }) =>
        withInstaller(bindings, async (installer) => {
          await installer?.cancel();
          return { job: (await installer?.job()) ?? null };
        }),
    }),
  ];
}

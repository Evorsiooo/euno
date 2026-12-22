import path from "node:path";
import { ESLint } from "eslint";
import stylelint from "stylelint";
import { describe, expect, it } from "vitest";

// Single ESLint instance avoids typescript-eslint projectService singleton mismatch
// while keeping eslint.config.mjs rules and boundary policies unmodified.
const eslint = new ESLint({
  overrideConfig: {
    languageOptions: {
      parserOptions: {
        // These probe paths are linted as if they existed; they must never be real files
        // (a real file listed here fails with a parsing error), so keep the names unused.
        projectService: {
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 16,
          allowDefaultProject: [
            "app/features/station-status/ui/StationStatusCard.tsx",
            "app/shared/ui/NetworkProbe.tsx",
            "app/shells/ProbeShell.tsx",
            "app/Probe.tsx",
            "app/features/station-status/ui/helper.ts",
            "app/features/station-status/helper.ts",
            "worker/services/x.ts",
            "unknown/dir/x.ts",
            "app/features/station-status/ui/VendorProbe.tsx",
            "app/features/voice-listener/ui/VendorProbe.tsx",
            "app/features/voice-listener/model/drivers/vendorProbe.ts",
          ],
        },
      },
    },
  },
});

async function lintExistingLayerFile(code: string, relativePath: string) {
  const results = await eslint.lintText(code, {
    filePath: path.resolve(relativePath),
  });
  return results[0]?.messages ?? [];
}

async function lintUnmappedPath(code: string, relativePath: string) {
  const results = await eslint.lintText(code, {
    filePath: path.resolve(relativePath),
  });
  return results[0]?.messages ?? [];
}

describe("mechanical dependency & style firewall", () => {
  it("blocks outward imports, vendor SDKs, and DOM globals inside core/", async () => {
    const outwardMessages = await lintExistingLayerFile(
      `import { type Database } from "../../platform/contracts";\nexport type X = Database;\n`,
      "core/clock/serverClock.ts",
    );
    expect(outwardMessages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const domMessages = await lintExistingLayerFile(
      `export const w = window.location.href;\n`,
      "core/clock/serverClock.ts",
    );
    expect(domMessages.some((m) => m.ruleId === "no-restricted-globals")).toBe(true);

    const reactMessages = await lintExistingLayerFile(
      `import { useState } from "react";\nexport const x = useState;\n`,
      "core/clock/serverClock.ts",
    );
    expect(reactMessages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  }, 15_000);

  it("blocks raw fetch, window/globalThis network bypasses, and platform/module leaks in app/ (.ts and .tsx)", async () => {
    const uiFetchMessages = await lintExistingLayerFile(
      `export async function load() { return fetch("/api/health"); }\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(uiFetchMessages.some((m) => m.ruleId === "no-restricted-globals")).toBe(true);

    // .ts helper files inside UI slices must also keep network bypass protections
    const uiHelperFetchMessages = await lintUnmappedPath(
      `export async function load() { return window.fetch("/x"); }\n`,
      "app/features/station-status/ui/helper.ts",
    );
    expect(uiHelperFetchMessages.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const sharedSocketMessages = await lintExistingLayerFile(
      `export function open() { return new globalThis.WebSocket("wss://example.com"); }\n`,
      "app/shared/ui/NetworkProbe.tsx",
    );
    expect(sharedSocketMessages.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const shellBeaconMessages = await lintExistingLayerFile(
      `export function ping() { return navigator.sendBeacon("/api/ping"); }\n`,
      "app/shells/ProbeShell.tsx",
    );
    expect(shellBeaconMessages.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const nestedBeaconMessages = await lintExistingLayerFile(
      `export function ping() { return window.navigator.sendBeacon("/ping"); }\n`,
      "app/shells/ProbeShell.tsx",
    );
    expect(nestedBeaconMessages.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const platformLeakMessages = await lintExistingLayerFile(
      `import { type Database } from "../../../../platform/contracts";\nexport type X = Database;\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(platformLeakMessages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const workerLeakMessages = await lintExistingLayerFile(
      `import { createApiRoutes } from "../../../../worker/routes";\nexport const r = createApiRoutes;\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(workerLeakMessages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const concreteModuleMessages = await lintExistingLayerFile(
      `import { templateModuleManifest } from "../modules/_template/manifest";\nexport const m = templateModuleManifest;\n`,
      "app/Probe.tsx",
    );
    expect(concreteModuleMessages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);
  }, 15_000);

  it("lets only the voice drivers folder import the provider voice libraries", async () => {
    const code = `import { Room } from "livekit-client";\nexport const r = Room;\n`;
    for (const file of ["app/features/station-status/ui/VendorProbe.tsx", "app/features/voice-listener/ui/VendorProbe.tsx"]) {
      const messages = await lintExistingLayerFile(code, file);
      expect(messages.some((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "boundaries/dependencies")).toBe(true);
    }
  });

  it("lets the voice drivers folder import only the listener libraries", async () => {
    const lint = (name: string) =>
      lintUnmappedPath(`import * as lib from "${name}";\nexport const l = lib;\n`, "app/features/voice-listener/model/drivers/vendorProbe.ts");
    for (const name of ["@cloudflare/realtimekit", "livekit-client", "@daily-co/daily-js"]) {
      expect((await lint(name)).some((m) => m.ruleId === "no-restricted-imports")).toBe(false);
    }
    for (const name of ["@cloudflare/workers-types", "livekit-server-sdk", "hono"]) {
      expect((await lint(name)).some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
    }
  }, 15_000);

  it("blocks unmapped directories via boundaries/no-unknown-files", async () => {
    const unmappedWorker = await lintUnmappedPath(
      `export const x = 1;\n`,
      "worker/services/x.ts",
    );
    expect(unmappedWorker.some((m) => m.ruleId === "boundaries/no-unknown-files")).toBe(true);

    const unmappedFeature = await lintUnmappedPath(
      `export const x = 1;\n`,
      "app/features/station-status/helper.ts",
    );
    expect(unmappedFeature.some((m) => m.ruleId === "boundaries/no-unknown-files")).toBe(true);

    const unmappedRoot = await lintUnmappedPath(
      `export const x = 1;\n`,
      "unknown/dir/x.ts",
    );
    expect(unmappedRoot.some((m) => m.ruleId === "boundaries/no-unknown-files")).toBe(true);
  }, 15_000);

  it("blocks direct and indirect raw Hono routes and vendor SDKs inside worker/", async () => {
    const routerGetMessages = await lintExistingLayerFile(
      `const router = { get: (_p: string, _fn: () => void) => undefined };\nrouter.get("/api/leaky", () => undefined);\n`,
      "worker/routes/health.ts",
    );
    expect(routerGetMessages.some((m) => m.ruleId === "euno/no-raw-hono-routes")).toBe(true);

    const indirectHonoBypass = await lintExistingLayerFile(
      `import { Hono } from "hono";\nconst web = new Hono();\nconst p = "/api/bypass";\nweb.get(p, () => new Response("ok"));\n`,
      "worker/app.ts",
    );
    expect(indirectHonoBypass.some((m) => m.ruleId === "euno/no-raw-hono-routes")).toBe(true);

    const entryCallbackRoute = await lintExistingLayerFile(
      `declare const someRouter: { get: (p: string, fn: () => Response) => void };\ndeclare const dynamicPath: string;\nsomeRouter.get(dynamicPath, () => new Response("ok"));\n`,
      "worker/app.ts",
    );
    expect(entryCallbackRoute.some((m) => m.ruleId === "euno/no-raw-hono-routes")).toBe(true);

    const hostRoute = await lintExistingLayerFile(
      `import { Hono } from "hono";\nconst web = new Hono();\nweb.get("/api/bypass", () => new Response("ok"));\nexport default web;\n`,
      "hosts/cloudflare/worker.ts",
    );
    expect(hostRoute.some((m) => m.ruleId === "euno/no-raw-hono-routes")).toBe(true);
    expect(hostRoute.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const sharedAppVendor = await lintExistingLayerFile(
      `import { DurableObject } from "cloudflare:workers";\nexport const d = DurableObject;\n`,
      "worker/services.ts",
    );
    expect(sharedAppVendor.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
    const sharedAppBarrel = await lintExistingLayerFile(
      `import { ChannelCoordinator } from "../platform/adapters/cloudflare";\nexport const c = ChannelCoordinator;\n`,
      "worker/services.ts",
    );
    expect(sharedAppBarrel.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);

    for (const spelling of ["../platform/adapters/cloudflare/", "../platform/adapters/cloudflare/index.js", "../platform/adapters/cloudflare/ChannelCoordinator", "../platform/adapters/cloudflare/ChannelCoordinator.ts"]) {
      const bypass = await lintExistingLayerFile(`import * as c from "${spelling}";\nexport const x = c;\n`, "worker/services.ts");
      expect(bypass.some((m) => m.ruleId === "no-restricted-imports"), spelling).toBe(true);
    }
    const singleFile = await lintExistingLayerFile(
      `import { RealtimeKitVoiceTransport } from "../platform/adapters/cloudflare/RealtimeKitVoiceTransport";\nexport const x = RealtimeKitVoiceTransport;\n`,
      "worker/services.ts",
    );
    expect(singleFile.some((m) => m.ruleId === "no-restricted-imports")).toBe(false);

    const newHonoMessages = await lintExistingLayerFile(
      `import { Hono } from "hono";\nexport const r = new Hono();\n`,
      "worker/routes/health.ts",
    );
    expect(newHonoMessages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
    expect(newHonoMessages.some((m) => m.ruleId === "no-restricted-syntax")).toBe(true);

    const routesDrizzleMessages = await lintExistingLayerFile(
      `import { sqliteTable } from "drizzle-orm/sqlite-core";\nexport const x = sqliteTable;\n`,
      "worker/routes/health.ts",
    );
    expect(routesDrizzleMessages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);

    const routesAwsMessages = await lintExistingLayerFile(
      `import { S3Client } from "@aws-sdk/client-s3";\nexport const c = S3Client;\n`,
      "worker/routes/health.ts",
    );
    expect(routesAwsMessages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);

    const routesAdapterMessages = await lintExistingLayerFile(
      `import { ChannelCoordinator } from "../../platform/adapters/cloudflare";\nexport const c = ChannelCoordinator;\n`,
      "worker/routes/health.ts",
    );
    expect(routesAdapterMessages.some((m) => m.ruleId === "boundaries/dependencies")).toBe(true);

    const defineRouteVendorMessages = await lintExistingLayerFile(
      `import { sqliteTable } from "drizzle-orm/sqlite-core";\nexport const x = sqliteTable;\n`,
      "worker/http/defineRoute.ts",
    );
    expect(defineRouteVendorMessages.some((m) => m.ruleId === "no-restricted-imports")).toBe(true);
  }, 15_000);

  it("blocks direct/indirect non-token JSX className values, forbidden CSS, any, @ts-ignore, and empty catch", async () => {
    const arbitraryClassMessages = await lintExistingLayerFile(
      `export function Bad() { return <div className="bg-[#ff0000] transition-all w-[137px]" />; }\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(arbitraryClassMessages.some((m) => m.ruleId === "euno/no-forbidden-classname")).toBe(true);

    const indirectClassMessages = await lintExistingLayerFile(
      `const c = "w-[137px] transition-all outline-red-500";\nexport function Bad() { return <div className={c} />; }\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(indirectClassMessages.some((m) => m.ruleId === "euno/no-forbidden-classname")).toBe(true);

    const variantObjectClassMessages = await lintExistingLayerFile(
      `const VARIANTS = { danger: "bg-red-500" };\nexport function Bad({ k }: { k: "danger" }) { return <div className={VARIANTS[k]} />; }\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(variantObjectClassMessages.some((m) => m.ruleId === "euno/no-forbidden-classname")).toBe(true);

    const rawStyle = await lintExistingLayerFile(
      `const w = "37px";\nexport function Bad({ on }: { on: boolean }) { return <><div style={{ color: "#123456" }} /><div style={{ width: on ? w : 37 }} /></>; }\n`,
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(rawStyle.filter((m) => m.ruleId === "euno/no-raw-style-value")).toHaveLength(2);

    const dataStyle = await lintExistingLayerFile(
      'export function Good({ at }: { at: number }) { return <div style={{ top: `${at / 2}%`, height: `calc(${at}% - var(--spacing))`, margin: 0 }} />; }\n',
      "app/features/station-status/ui/StationStatusCard.tsx",
    );
    expect(dataStyle.filter((m) => m.ruleId === "euno/no-raw-style-value")).toEqual([]);

    const integrityEscapes = await lintExistingLayerFile(
      `// @ts-ignore\nexport const badAny = ({} as any);\nexport function swallow() { try { return 1; } catch {} }\n`,
      "core/clock/serverClock.ts",
    );
    expect(integrityEscapes.some((m) => m.ruleId === "@typescript-eslint/ban-ts-comment")).toBe(true);
    expect(integrityEscapes.some((m) => m.ruleId === "@typescript-eslint/no-explicit-any")).toBe(true);
    expect(integrityEscapes.some((m) => m.ruleId === "no-empty")).toBe(true);

    const cssResult = await stylelint.lint({
      code: ".bad { color: #ff0000; transition: opacity 200ms, all 100ms; }\n@keyframes grow { from { width: 10px; } to { width: 20px; } }",
      codeFilename: "app/features/station-status/ui/bad.css",
    });
    const ruleIds = cssResult.results[0]?.warnings.map((w) => w.rule) ?? [];
    expect(ruleIds).toContain("color-no-hex");
    expect(ruleIds).toContain("declaration-property-value-disallowed-list");
    expect(ruleIds).toContain("euno/no-layout-keyframes");
  }, 15_000);
});

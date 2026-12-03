import { describe, expect, it, vi } from "vitest";
import { CLOUDFLARE_USAGE_PRESETS } from "../../platform/adapters/cloudflare/usagePresets";
import { declareCloudflareUsage } from "../../platform/adapters/cloudflare/usageSources";
import { LocalCoordinator } from "../../platform/adapters/local";
import { MetricRegistry } from "../../platform/adapters/usage";
import type { VoiceSessionState } from "../../platform/adapters/voice";
import { parseAppConfig } from "../../worker/config";
import { createUsageRuntime, createVoiceRouter } from "../../worker/services";
import { makeServices, openTestDatabase } from "./support/services";

const VOICE_ENV = {
  CLOUDFLARE_VOICE_ACCOUNT_ID: "acct",
  CLOUDFLARE_VOICE_APP_ID: "app",
  CLOUDFLARE_VOICE_API_TOKEN: "token",
  CLOUDFLARE_VOICE_PRESET_HOST: "p-host",
  CLOUDFLARE_VOICE_PRESET_COHOST: "p-cohost",
  CLOUDFLARE_VOICE_PRESET_GUEST: "p-guest",
  CLOUDFLARE_VOICE_PRESET_LISTENER: "p-listener",
};
const SHOW: VoiceSessionState = { channelId: "c", sessionId: "s", activeProviderId: null, usedProviderIds: [], rooms: {} };

describe("createUsageRuntime", () => {
  it("lists dated presets without their numbers, resolves known ones and returns null for unknown ones", () => {
    const { usage } = makeServices();
    const listed = usage.admin.listPresets();
    expect(listed.map((p) => p.id)).toEqual(CLOUDFLARE_USAGE_PRESETS.map((p) => p.id));
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual(["checkedOn", "id", "name", "provider", "sourceUrl"]);
    expect(usage.admin.presetLimits(CLOUDFLARE_USAGE_PRESETS[0]?.id ?? "")?.length).toBeGreaterThan(0);
    expect(usage.admin.presetLimits("no-such-preset")).toBeNull();
  });

  it("hands the recorder to the database opener so the adapter can count its own rows", () => {
    const registry = new MetricRegistry();
    declareCloudflareUsage(registry);
    const seen: unknown[] = [];
    createUsageRuntime({
      registry, store: new LocalCoordinator(), presets: [],
      openDatabase: (recorder) => { seen.push(recorder); return openTestDatabase(); },
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveProperty("recordUsage");
  });

  it("flushes at most once per 10 seconds until the admin's setting is loaded", async () => {
    const services = makeServices();
    const add = vi.spyOn(services.local, "addUsage");
    const { recorder } = services.usage;
    recorder.recordUsage("http.requests", "cloudflare-workers", 1);
    expect(await recorder.flushIfDue()).toBe(true);
    expect(add).toHaveBeenCalledTimes(1);
    recorder.recordUsage("http.requests", "cloudflare-workers", 1);
    expect(await recorder.flushIfDue()).toBe(false);
    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe("createVoiceRouter", () => {
  const { usage } = makeServices();

  it("returns null when no voice provider is set up", () => {
    expect(createVoiceRouter({ config: null, usage, log: () => undefined })).toBeNull();
    expect(createVoiceRouter({ config: { cloudflare: null }, usage, log: () => undefined })).toBeNull();
  });

  it("fails at start when the host did not declare the voice source, instead of ignoring limits", () => {
    const services = makeServices();
    const bare = new MetricRegistry();
    expect(() =>
      createVoiceRouter({ config: parseAppConfig(VOICE_ENV).voice, usage: { ...services.usage, registry: bare }, log: () => undefined }),
    ).toThrow();
  });

  it("builds a router for Cloudflare that joins through the provider API and counts under the provider id", async () => {
    const calls: string[] = [];
    const fetchFn = vi.fn((input: RequestInfo | URL) => {
      calls.push(input instanceof Request ? input.url : input.toString());
      const body = calls.length === 1
        ? { success: true, data: { id: "meeting-1" } }
        : { success: true, data: { id: "p-1", token: "tok" } };
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
    });
    const config = parseAppConfig(VOICE_ENV).voice;
    const router = createVoiceRouter({ config, usage, log: () => undefined, fetchFn });
    expect(router).not.toBeNull();
    const result = await router?.join(SHOW, { participantId: "dj", role: "host", ttlSeconds: 60 }, true);
    expect(result?.kind).toBe("joined");
    expect(calls[0]).toContain("/accounts/acct/realtime/kit/app/meetings");
    expect(result?.state.activeProviderId).toBe("cloudflare");

    await router?.recordUsage("cloudflare", 5);
    expect(usage.recorder.pendingAmount("voice.minutes", "cloudflare")).toBe(5);
  });

  it("pauses listeners, not the DJ, once the admin's hard limit for voice minutes is reached", async () => {
    const services = makeServices();
    await services.usage.admin.settingsStore.saveChange({
      upsertLimits: [{ scope: "site", provider: "cloudflare", metric: "voice.minutes", softLimit: 1, hardLimit: 2, enabled: true }],
    });
    services.usage.recorder.recordUsage("voice.minutes", "cloudflare", 5);
    await services.usage.recorder.flush();
    services.usage.evaluator.invalidate();
    const router = createVoiceRouter({ config: parseAppConfig(VOICE_ENV).voice, usage: services.usage, log: () => undefined });
    const plan = await router?.plan(SHOW, true);
    expect(plan).toMatchObject({ activeProviderId: "cloudflare", listenersPaused: true });
  });
});

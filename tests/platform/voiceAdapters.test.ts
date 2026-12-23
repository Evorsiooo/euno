import { describe, expect, it } from "vitest";
import { RealtimeKitVoiceTransport } from "../../platform/adapters/cloudflare/RealtimeKitVoiceTransport";
import { LocalVoiceTransport } from "../../platform/adapters/local/LocalVoiceTransport";
import { VoiceTransportError } from "../../platform/adapters/voice";

const PRESETS = { host: "p-host", cohost: "p-cohost", guest: "p-guest", listener: "p-listener" };
const NOW = 1_700_000_000_000;

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/**
 * Responses copy the 200 examples of the official API reference
 * (create a meeting, add a participant). Requests are recorded and asserted
 * against the documented path, method, auth header and body fields.
 */
function documentedFetch(calls: Call[], status = 200): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({
      url,
      method: String(init?.method),
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(init?.body as string) as Record<string, unknown>,
    });
    if (status !== 200) return new Response("denied", { status });
    if (url.endsWith("/participants")) {
      return Response.json({
        success: true,
        data: {
          id: "182bd5e5-6e1a-4fe4-a799-aa6d9a6ab26e",
          token: "auth-token-1",
          created_at: "2019-12-27T18:11:19.117Z",
          custom_participant_id: "dj-1",
          preset_name: "p-host",
          updated_at: "2019-12-27T18:11:19.117Z",
        },
      });
    }
    return Response.json({ success: true, data: { id: "6fe9b1a4-0000-4000-8000-000000000001", title: "ch-1:s-1" } });
  };
}

function cloudflare(fetchFn: typeof fetch, extra: { timeoutMs?: number } = {}): RealtimeKitVoiceTransport {
  return new RealtimeKitVoiceTransport({
    accountId: "acct",
    appId: "app",
    apiToken: "tok",
    presets: PRESETS,
    nowFn: () => NOW,
    fetchFn,
    ...extra,
  });
}

describe("RealtimeKitVoiceTransport", () => {
  it("creates a meeting and a participant with the documented request shape", async () => {
    const calls: Call[] = [];
    const t = cloudflare(documentedFetch(calls));
    const { roomRef } = await t.openRoom({ channelId: "ch-1", sessionId: "s-1" });
    expect(roomRef).toBe("6fe9b1a4-0000-4000-8000-000000000001");
    const join = await t.createJoin({ roomRef, participantId: "dj-1", role: "host", ttlSeconds: 120 });

    expect(calls[0]).toMatchObject({
      url: "https://api.cloudflare.com/client/v4/accounts/acct/realtime/kit/app/meetings",
      method: "POST",
      body: { title: "ch-1:s-1" },
    });
    expect(calls[0]?.headers.authorization).toBe("Bearer tok");
    expect(calls[1]).toMatchObject({
      url: `https://api.cloudflare.com/client/v4/accounts/acct/realtime/kit/app/meetings/${roomRef}/participants`,
      method: "POST",
      body: {
        custom_participant_id: "dj-1",
        preset_name: "p-host",
        token: { expires_on: new Date(NOW + 120_000).toISOString() },
      },
    });
    expect(join).toEqual({
      providerId: "cloudflare",
      clientKind: "cloudflare-realtimekit",
      endpoint: null,
      token: "auth-token-1",
      expiresAtUtcMs: NOW + 120_000,
      roomRef,
      memberId: "182bd5e5-6e1a-4fe4-a799-aa6d9a6ab26e",
    });
  });

  it("kicks a participant by the id it gave them, and does nothing without one", async () => {
    const calls: Call[] = [];
    const t = cloudflare(documentedFetch(calls));
    await t.removeParticipant("meeting-1", { participantId: "g-1", memberId: null });
    expect(calls).toEqual([]);
    await t.removeParticipant("meeting-1", { participantId: "g-1", memberId: "member-9" });
    expect(calls[0]).toMatchObject({
      url: "https://api.cloudflare.com/client/v4/accounts/acct/realtime/kit/app/meetings/meeting-1/active-session/kick",
      method: "POST",
      body: { participant_ids: ["member-9"] },
    });
  });

  it("mutes by member id, and leaves unmuting to the person's own page", async () => {
    const calls: Call[] = [];
    const t = cloudflare(documentedFetch(calls));
    await t.setMuted("meeting-1", { participantId: "g-1", memberId: null }, true);
    await t.setMuted("meeting-1", { participantId: "g-1", memberId: "member-9" }, false);
    expect(calls).toEqual([]);
    await t.setMuted("meeting-1", { participantId: "g-1", memberId: "member-9" }, true);
    expect(calls[0]).toMatchObject({
      url: "https://api.cloudflare.com/client/v4/accounts/acct/realtime/kit/app/meetings/meeting-1/active-session/mute",
      body: { participant_ids: ["member-9"] },
    });
  });

  it("maps every role to its own preset", async () => {
    const calls: Call[] = [];
    const t = cloudflare(documentedFetch(calls));
    for (const role of ["host", "cohost", "guest", "listener"] as const) {
      await t.createJoin({ roomRef: "r", participantId: "u", role, ttlSeconds: 60 });
    }
    expect(calls.map((c) => c.body.preset_name)).toEqual(["p-host", "p-cohost", "p-guest", "p-listener"]);
  });

  it("fails closed with generic messages and keeps detail separate", async () => {
    const t503 = cloudflare(documentedFetch([], 503));
    await expect(t503.openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({
      name: "VoiceTransportError",
      kind: "unavailable",
      message: "Voice is unavailable right now.",
      detail: "HTTP 503",
    });
    const t403 = cloudflare(documentedFetch([], 403));
    await expect(t403.openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "rejected" });
    const bad = cloudflare(async () => Response.json({ success: false }));
    await expect(bad.openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "bad_response" });
    const noToken = cloudflare(async () => Response.json({ success: true, data: {} }));
    await expect(noToken.createJoin({ roomRef: "r", participantId: "u", role: "host", ttlSeconds: 5 })).rejects.toMatchObject({
      kind: "bad_response",
    });
    const notJson = cloudflare(async () => new Response("<html>", { status: 200 }));
    await expect(notJson.openRoom({ channelId: "c", sessionId: "s" })).rejects.toBeInstanceOf(VoiceTransportError);
  });

  it("bounds a stalled request and a stalled body", async () => {
    const hang: typeof fetch = (_i, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(cloudflare(hang, { timeoutMs: 15 }).openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({
      kind: "unavailable",
    });
    const stalledBody: typeof fetch = async (_i, init) => {
      const stream = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
        },
      });
      return new Response(stream, { status: 200 });
    };
    await expect(cloudflare(stalledBody, { timeoutMs: 15 }).openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("validates configuration and input", async () => {
    const make = (o: Partial<ConstructorParameters<typeof RealtimeKitVoiceTransport>[0]>) =>
      new RealtimeKitVoiceTransport({ accountId: "a", appId: "b", apiToken: "c", presets: PRESETS, ...o });
    expect(() => make({ accountId: " " })).toThrow(VoiceTransportError);
    expect(() => make({ appId: "" })).toThrow(VoiceTransportError);
    expect(() => make({ apiToken: "" })).toThrow(VoiceTransportError);
    expect(() => make({ presets: { ...PRESETS, listener: "" } })).toThrow(VoiceTransportError);
    expect(() => make({ timeoutMs: 0 })).toThrow(VoiceTransportError);
    const t = cloudflare(documentedFetch([]));
    await expect(t.openRoom({ channelId: "", sessionId: "s" })).rejects.toMatchObject({ kind: "invalid_request" });
    await expect(t.createJoin({ roomRef: "r", participantId: "u", role: "host", ttlSeconds: 0 })).rejects.toMatchObject({
      kind: "invalid_request",
    });
    // The API reference caps a token window at 100 days.
    const hundredDays = 100 * 24 * 60 * 60;
    await expect(t.createJoin({ roomRef: "r", participantId: "u", role: "host", ttlSeconds: hundredDays + 1 })).rejects.toMatchObject({
      kind: "invalid_request",
    });
    await expect(t.createJoin({ roomRef: "r", participantId: "u", role: "host", ttlSeconds: hundredDays })).resolves.toBeDefined();
    await expect(
      t.createJoin({ roomRef: "r", participantId: "u", role: "admin" as "host", ttlSeconds: 5 }),
    ).rejects.toMatchObject({ kind: "invalid_request" });
    await expect(t.closeRoom("r")).resolves.toBeUndefined();
    await expect(t.closeRoom(" ")).rejects.toBeInstanceOf(VoiceTransportError);
  });
});

describe("LocalVoiceTransport", () => {
  it("needs an open room and rejects bad input", async () => {
    const t = new LocalVoiceTransport({ providerId: "fake-a", nowFn: () => NOW });
    await expect(t.createJoin({ roomRef: "x", participantId: "u", role: "host", ttlSeconds: 5 })).rejects.toMatchObject({
      kind: "rejected",
    });
    const { roomRef } = await t.openRoom({ channelId: "c", sessionId: "s" });
    const join = await t.createJoin({ roomRef, participantId: "u", role: "guest", ttlSeconds: 5 });
    expect(join).toMatchObject({ providerId: "fake-a", clientKind: "local-test", expiresAtUtcMs: NOW + 5000 });
    await expect(t.createJoin({ roomRef, participantId: " ", role: "guest", ttlSeconds: 5 })).rejects.toMatchObject({
      kind: "invalid_request",
    });
    await expect(t.createJoin({ roomRef, participantId: "u", role: "guest", ttlSeconds: -1 })).rejects.toMatchObject({
      kind: "invalid_request",
    });
    await expect(t.openRoom({ channelId: "", sessionId: "s" })).rejects.toMatchObject({ kind: "invalid_request" });
    await t.closeRoom(roomRef);
    await expect(t.createJoin({ roomRef, participantId: "u", role: "guest", ttlSeconds: 5 })).rejects.toMatchObject({
      kind: "rejected",
    });
  });
});


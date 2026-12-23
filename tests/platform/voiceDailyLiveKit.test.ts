import { describe, expect, it } from "vitest";
import { DailyVoiceTransport } from "../../platform/adapters/daily";
import { LiveKitVoiceTransport } from "../../platform/adapters/livekit";
import { VoiceTransportError } from "../../platform/adapters/voice";

const NOW = 1_700_000_000_000;
const ROOM = "https://euno.daily.co/abc-room_1";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
}

function recorder(answer: (call: Call) => Response): { calls: Call[]; fetchFn: typeof fetch } {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const call: Call = {
      url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      method: String(init?.method),
      headers: init?.headers as Record<string, string>,
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null,
    };
    calls.push(call);
    return answer(call);
  };
  return { calls, fetchFn };
}

/** Answers copy the documented 200 shapes (create room returns `url`; create meeting token returns `token`). */
const dailyAnswer = (call: Call): Response => {
  if (call.url.endsWith("/rooms") && call.method === "POST") {
    return Response.json({ id: "id-1", name: "abc-room_1", api_created: true, privacy: "private", url: ROOM, created_at: "2026-01-01T00:00:00.000Z", config: {} });
  }
  if (call.url.endsWith("/meeting-tokens")) return Response.json({ token: "jwt-daily" });
  return Response.json({ deleted: true, name: "abc-room_1" });
};

const daily = (fetchFn: typeof fetch) => new DailyVoiceTransport({ apiKey: " key ", fetchFn, nowFn: () => NOW });

describe("DailyVoiceTransport", () => {
  it("opens a private room that ends on its own and returns its URL as the room reference", async () => {
    const { calls, fetchFn } = recorder(dailyAnswer);
    expect(await daily(fetchFn).openRoom({ channelId: "c", sessionId: "s" })).toEqual({ roomRef: ROOM });
    expect(calls[0]).toMatchObject({ url: "https://api.daily.co/v1/rooms", method: "POST" });
    expect(calls[0]?.headers.authorization).toBe("Bearer key");
    const body = calls[0]?.body as { privacy: string; properties: { exp: number; start_video_off: boolean } };
    expect(body.privacy).toBe("private");
    expect(body.properties.start_video_off).toBe(true);
    expect(body.properties.exp).toBe(Math.trunc(NOW / 1000) + 100 * 24 * 60 * 60);
  });

  it("issues an owner token to a DJ that never ejects, and a listen-only token that ejects at expiry", async () => {
    const { calls, fetchFn } = recorder(dailyAnswer);
    const transport = daily(fetchFn);
    const dj = await transport.createJoin({ roomRef: ROOM, participantId: "dj-1", role: "host", ttlSeconds: 600 });
    expect(dj).toEqual({ providerId: "daily", clientKind: "daily", endpoint: ROOM, token: "jwt-daily", expiresAtUtcMs: NOW + 600_000, roomRef: ROOM });
    expect(calls[0]).toMatchObject({ url: "https://api.daily.co/v1/meeting-tokens", method: "POST" });
    expect(calls[0]?.body).toEqual({
      properties: {
        room_name: "abc-room_1", user_id: "dj-1", is_owner: true, exp: Math.trunc(NOW / 1000) + 600,
        start_video_off: true, start_audio_off: false, permissions: { canSend: ["audio"] }, eject_at_token_exp: false,
      },
    });
    await transport.createJoin({ roomRef: ROOM, participantId: "l-1", role: "listener", ttlSeconds: 60 });
    expect(calls[1]?.body).toMatchObject({ properties: { is_owner: false, start_audio_off: true, permissions: { canSend: false }, eject_at_token_exp: true } });
    await transport.createJoin({ roomRef: ROOM, participantId: "g-1", role: "guest", ttlSeconds: 60 });
    expect(calls[2]?.body).toMatchObject({ properties: { is_owner: false, permissions: { canSend: ["audio"] }, eject_at_token_exp: true } });
  });

  it("keeps a user id of 36 characters as is and hashes a longer one", async () => {
    const { calls, fetchFn } = recorder(dailyAnswer);
    const transport = daily(fetchFn);
    const exact = "a".repeat(36);
    await transport.createJoin({ roomRef: ROOM, participantId: exact, role: "host", ttlSeconds: 60 });
    await transport.createJoin({ roomRef: ROOM, participantId: `sso:${"b".repeat(60)}`, role: "host", ttlSeconds: 60 });
    await transport.createJoin({ roomRef: ROOM, participantId: `sso:${"c".repeat(60)}`, role: "host", ttlSeconds: 60 });
    const ids = calls.map((c) => (c.body?.properties as { user_id: string }).user_id);
    expect(ids[0]).toBe(exact);
    expect(ids[1]).toMatch(/^[0-9a-f]{36}$/);
    expect(ids[2]).toMatch(/^[0-9a-f]{36}$/);
    expect(ids[1]).not.toBe(ids[2]);
  });

  it("deletes the room on close, treats an already-gone room as done, and rejects a room that is not a Daily URL", async () => {
    const ok = recorder(dailyAnswer);
    await daily(ok.fetchFn).closeRoom(ROOM);
    expect(ok.calls[0]).toMatchObject({ url: "https://api.daily.co/v1/rooms/abc-room_1", method: "DELETE", body: null });
    await expect(daily(recorder(() => new Response("gone", { status: 404 })).fetchFn).closeRoom(ROOM)).resolves.toBeUndefined();
    await expect(daily(recorder(() => new Response("no", { status: 403 })).fetchFn).closeRoom(ROOM)).rejects.toMatchObject({ kind: "rejected" });
    for (const bad of ["not a url", "http://euno.daily.co/x", "https://evil.example/x", "https://euno.daily.co/a/b", "https://euno.daily.co/"]) {
      await expect(daily(ok.fetchFn).closeRoom(bad)).rejects.toMatchObject({ kind: "invalid_request" });
    }
  });

  it("maps provider failures to a kind without exposing detail, and checks inputs", async () => {
    const down = daily(recorder(() => new Response("oops", { status: 503 })).fetchFn);
    await expect(down.openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "unavailable", message: "Voice is unavailable right now." });
    await expect(daily(recorder(() => new Response("slow", { status: 429 })).fetchFn).openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "unavailable" });
    await expect(daily(recorder(() => new Response("no", { status: 401 })).fetchFn).openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "rejected" });
    await expect(daily(recorder(() => Response.json({ name: "x" })).fetchFn).openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "bad_response" });
    await expect(daily(recorder(() => Response.json({})).fetchFn).createJoin({ roomRef: ROOM, participantId: "p", role: "host", ttlSeconds: 60 })).rejects.toMatchObject({ kind: "bad_response" });
    await expect(daily(recorder(() => Response.json([1])).fetchFn).openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "bad_response" });
    const ok = daily(recorder(dailyAnswer).fetchFn);
    for (const ttlSeconds of [0, -1, Number.NaN, 100 * 24 * 60 * 60 + 1]) {
      await expect(ok.createJoin({ roomRef: ROOM, participantId: "p", role: "host", ttlSeconds })).rejects.toMatchObject({ kind: "invalid_request" });
    }
    await expect(ok.openRoom({ channelId: " ", sessionId: "s" })).rejects.toBeInstanceOf(VoiceTransportError);
    expect(() => new DailyVoiceTransport({ apiKey: " " })).toThrow(VoiceTransportError);
  });

  it("removes one person and keeps them from coming back", async () => {
    const { calls, fetchFn } = recorder(() => Response.json({ ejectedIds: ["g-1"] }));
    await daily(fetchFn).removeParticipant(ROOM, { participantId: "g-1", memberId: null });
    expect(calls[0]).toMatchObject({ url: "https://api.daily.co/v1/rooms/abc-room_1/eject", method: "POST", body: { user_ids: ["g-1"], ban: true } });
  });

  it("takes away one person's right to send, found by their user id among those present", async () => {
    const { calls, fetchFn } = recorder((call) =>
      Response.json(call.url.endsWith("/presence") ? { total_count: 2, data: [{ id: "p-1", userId: "g-1" }, { id: "p-2", userId: "other" }] } : { status: "sent" }),
    );
    await daily(fetchFn).setMuted(ROOM, { participantId: "g-1", memberId: null }, true);
    await daily(fetchFn).setMuted(ROOM, { participantId: "g-1", memberId: null }, false);
    await daily(fetchFn).setMuted(ROOM, { participantId: "gone", memberId: null }, true);
    const url = "https://api.daily.co/v1/rooms/abc-room_1";
    expect(calls).toMatchObject([
      { url: `${url}/presence`, method: "GET" },
      { url: `${url}/update-permissions`, method: "POST", body: { data: { "p-1": { canSend: false } } } },
      { url: `${url}/presence` },
      { body: { data: { "p-1": { canSend: ["audio"] } } } },
      { url: `${url}/presence` },
    ]);
  });

  it("stops a stalled call at the admin's timeout", async () => {
    const stalled: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    const transport = new DailyVoiceTransport({
      apiKey: "k", fetchFn: stalled,
      tuning: async () => ({ requestTimeoutMs: 20, maxTokenLifeSeconds: 1000, unavailableFromStatus: 500, unavailableStatuses: [429] }),
    });
    await expect(transport.openRoom({ channelId: "c", sessionId: "s" })).rejects.toMatchObject({ kind: "unavailable" });
  });
});

const SECRET = "livekit-secret-0123456789abcdef0123456789";

function decode(token: string): { header: Record<string, unknown>; payload: Record<string, unknown>; signed: string; signature: string } {
  const [h = "", p = "", s = ""] = token.split(".");
  const json = (part: string) => JSON.parse(atob(part.replaceAll("-", "+").replaceAll("_", "/"))) as Record<string, unknown>;
  return { header: json(h), payload: json(p), signed: `${h}.${p}`, signature: s };
}

async function verifies(token: string, secret = SECRET): Promise<boolean> {
  const { signed, signature } = decode(token);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(atob(signature.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  return crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(signed));
}

const livekit = (fetchFn: typeof fetch = recorder(() => Response.json({})).fetchFn) =>
  new LiveKitVoiceTransport({ url: "wss://euno-1.livekit.cloud", apiKey: "APIkey", apiSecret: SECRET, fetchFn, nowFn: () => NOW });

describe("LiveKitVoiceTransport", () => {
  it("names a room without calling LiveKit, because LiveKit creates it on the first join", async () => {
    const { calls, fetchFn } = recorder(() => Response.json({}));
    expect(await livekit(fetchFn).openRoom({ channelId: "main", sessionId: "s-1" })).toEqual({ roomRef: "main:s-1" });
    expect(calls).toHaveLength(0);
  });

  it("signs a DJ token that may publish a microphone, and a listener token that may only subscribe", async () => {
    const transport = livekit();
    const dj = await transport.createJoin({ roomRef: "main:s-1", participantId: "dj-1", role: "host", ttlSeconds: 600 });
    expect(dj).toMatchObject({ providerId: "livekit", clientKind: "livekit", endpoint: "wss://euno-1.livekit.cloud", expiresAtUtcMs: NOW + 600_000, roomRef: "main:s-1" });
    const parsed = decode(dj.token);
    expect(parsed.header).toEqual({ alg: "HS256", typ: "JWT" });
    expect(parsed.payload).toEqual({
      iss: "APIkey", sub: "dj-1", exp: Math.trunc(NOW / 1000) + 600,
      video: { room: "main:s-1", roomJoin: true, canPublish: true, canPublishData: false, canSubscribe: true, canPublishSources: ["microphone"] },
    });
    expect(await verifies(dj.token)).toBe(true);
    expect(await verifies(dj.token, "another-secret-0123456789abcdef012345")).toBe(false);

    const listener = decode((await transport.createJoin({ roomRef: "main:s-1", participantId: "l-1", role: "listener", ttlSeconds: 60 })).token);
    expect(listener.payload.video).toEqual({ room: "main:s-1", roomJoin: true, canPublish: false, canPublishData: false, canSubscribe: true });
    const guest = decode((await transport.createJoin({ roomRef: "main:s-1", participantId: "g-1", role: "guest", ttlSeconds: 60 })).token);
    expect((guest.payload.video as { canPublish: boolean }).canPublish).toBe(true);
  });

  it("counts the people in a room with an admin token for that room only, and reads an empty room as zero", async () => {
    const answers = [Response.json({ participants: [{ identity: "a" }, { identity: "b" }] }), Response.json({})];
    const { calls, fetchFn } = recorder(() => answers.shift() ?? Response.json({}));
    const transport = livekit(fetchFn);
    expect(await transport.countParticipants("main:s-1")).toBe(2);
    expect(calls[0]).toMatchObject({ url: "https://euno-1.livekit.cloud/twirp/livekit.RoomService/ListParticipants", method: "POST", body: { room: "main:s-1" } });
    const token = (calls[0]?.headers.authorization ?? "").replace("Bearer ", "");
    expect(decode(token).payload.video).toEqual({ roomAdmin: true, room: "main:s-1" });
    expect(await verifies(token)).toBe(true);
    expect(await transport.countParticipants("main:s-1")).toBe(0);
    await expect(livekit(recorder(() => Response.json({ participants: "x" })).fetchFn).countParticipants("r")).rejects.toMatchObject({ kind: "bad_response" });
  });

  it("deletes a room with a room-create token, tolerates a missing room, and makes admin tokens last a little longer than one call", async () => {
    const { calls, fetchFn } = recorder(() => Response.json({}));
    await livekit(fetchFn).closeRoom("main:s-1");
    expect(calls[0]).toMatchObject({ url: "https://euno-1.livekit.cloud/twirp/livekit.RoomService/DeleteRoom", body: { room: "main:s-1" } });
    const admin = decode((calls[0]?.headers.authorization ?? "").replace("Bearer ", ""));
    expect(admin.payload.video).toEqual({ roomCreate: true });
    expect(admin.payload.exp).toBe(Math.trunc(NOW / 1000) + 10 + 1);
    expect(admin.payload).not.toHaveProperty("sub");
    await expect(livekit(recorder(() => new Response("gone", { status: 404 })).fetchFn).closeRoom("r")).resolves.toBeUndefined();
    await expect(livekit(recorder(() => new Response("down", { status: 502 })).fetchFn).closeRoom("r")).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("checks its inputs and accepts an https server address", async () => {
    const transport = livekit();
    for (const ttlSeconds of [0, -5, Number.NaN, 100 * 24 * 60 * 60 + 1]) {
      await expect(transport.createJoin({ roomRef: "r", participantId: "p", role: "host", ttlSeconds })).rejects.toMatchObject({ kind: "invalid_request" });
    }
    await expect(transport.createJoin({ roomRef: " ", participantId: "p", role: "host", ttlSeconds: 60 })).rejects.toBeInstanceOf(VoiceTransportError);
    await expect(transport.openRoom({ channelId: "", sessionId: "s" })).rejects.toBeInstanceOf(VoiceTransportError);
    for (const url of ["", "not a url", "ftp://x.example"]) {
      expect(() => new LiveKitVoiceTransport({ url, apiKey: "k", apiSecret: "s" })).toThrow(VoiceTransportError);
    }
    expect(() => new LiveKitVoiceTransport({ url: "wss://x", apiKey: " ", apiSecret: "s" })).toThrow(VoiceTransportError);
    expect(() => new LiveKitVoiceTransport({ url: "wss://x", apiKey: "k", apiSecret: " " })).toThrow(VoiceTransportError);
    const https = new LiveKitVoiceTransport({ url: "https://lk.example.com/", apiKey: "k", apiSecret: SECRET, nowFn: () => NOW });
    expect((await https.createJoin({ roomRef: "r", participantId: "p", role: "listener", ttlSeconds: 60 })).endpoint).toBe("wss://lk.example.com");
    const local = new LiveKitVoiceTransport({ url: "ws://localhost:7880", apiKey: "k", apiSecret: SECRET, nowFn: () => NOW });
    expect((await local.createJoin({ roomRef: "r", participantId: "p", role: "listener", ttlSeconds: 60 })).endpoint).toBe("ws://localhost:7880");
  });

  it("removes one person with an admin token for that room", async () => {
    const { calls, fetchFn } = recorder(() => Response.json({}));
    const transport = new LiveKitVoiceTransport({ url: "wss://lk.example", apiKey: "key", apiSecret: "secret", fetchFn, nowFn: () => NOW });
    await transport.removeParticipant("room-1", { participantId: "g-1", memberId: null });
    expect(calls[0]).toMatchObject({ url: "https://lk.example/twirp/livekit.RoomService/RemoveParticipant", body: { room: "room-1", identity: "g-1" } });
  });

  it("takes away and gives back one person's right to publish", async () => {
    const { calls, fetchFn } = recorder(() => Response.json({}));
    const transport = new LiveKitVoiceTransport({ url: "wss://lk.example", apiKey: "key", apiSecret: "secret", fetchFn, nowFn: () => NOW });
    await transport.setMuted("room-1", { participantId: "g-1", memberId: null }, true);
    await transport.setMuted("room-1", { participantId: "g-1", memberId: null }, false);
    const permission = { canSubscribe: true, canPublishData: false, canPublishSources: ["MICROPHONE"] };
    expect(calls).toMatchObject([
      { url: "https://lk.example/twirp/livekit.RoomService/UpdateParticipant", body: { room: "room-1", identity: "g-1", permission: { ...permission, canPublish: false } } },
      { body: { permission: { ...permission, canPublish: true } } },
    ]);
  });

  it("declares both its allowances: minutes and people at once", () => {
    expect(livekit().capabilities).toEqual({ audioOnly: true, maxParticipants: null, usageMetric: "voice.minutes", alsoMeasuredIn: ["voice.peak_participants", "voice.egress_bytes"] });
  });
});

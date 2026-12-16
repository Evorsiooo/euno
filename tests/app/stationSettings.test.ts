import { afterEach, describe, expect, it, vi } from "vitest";
import { STATION_FALLBACK, stationFromAnswer } from "../../app/entities/station/station";
import { postAuth } from "../../app/features/auth/model/authRequest";
import { bodyFromForm, formFromAnswer } from "../../app/features/station-settings/model/stationForm";

afterEach(() => vi.unstubAllGlobals());

describe("the public station settings answer", () => {
  it("reads the station values", () => {
    const body = { settings: { station: { name: "Radio Test", tagline: "Hi", timeZone: "Europe/Paris", requestTimeoutSeconds: 20 } } };
    expect(stationFromAnswer(body)).toEqual({ name: "Radio Test", tagline: "Hi", timeZone: "Europe/Paris", requestTimeoutSeconds: 20 });
  });

  it("keeps the starting value for anything missing or of the wrong type", () => {
    expect(stationFromAnswer(null)).toEqual(STATION_FALLBACK);
    expect(stationFromAnswer({ settings: { station: { name: "  ", tagline: 3, timeZone: "", requestTimeoutSeconds: 0 } } })).toEqual(STATION_FALLBACK);
    expect(stationFromAnswer({ settings: { station: { name: "Only name" } } })).toEqual({ ...STATION_FALLBACK, name: "Only name" });
  });
});

describe("the Station form", () => {
  it("reads the admin answer into text fields and back into a request", () => {
    const form = formFromAnswer({ settings: { name: "A", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 15 } });
    expect(form).toEqual({ name: "A", tagline: "", timeZone: "UTC", timeoutSeconds: "15" });
    expect(bodyFromForm({ name: "A", tagline: "", timeZone: "UTC", timeoutSeconds: " 20 " })).toEqual({ name: "A", tagline: "", timeZone: "UTC", requestTimeoutSeconds: 20 });
  });

  it("refuses an answer of another shape and a time limit that is not a whole number", () => {
    expect(formFromAnswer({ settings: { name: "A" } })).toBeNull();
    const base = { name: "A", tagline: "", timeZone: "UTC" };
    for (const timeoutSeconds of ["", "abc", "1.5", "  "]) expect(bodyFromForm({ ...base, timeoutSeconds })).toBeNull();
  });
});

describe("the sign-in request time limit", () => {
  const never = (_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));

  it("gives up after the station's time limit and says unavailable", async () => {
    vi.stubGlobal("fetch", never);
    const started = Date.now();
    const outcome = await postAuth("/api/auth/sign-in", { username: "a" }, new AbortController().signal, 0.05);
    expect(outcome).toEqual({ kind: "unavailable" });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("still rejects, not unavailable, when the person leaves the screen", async () => {
    vi.stubGlobal("fetch", never);
    const leave = new AbortController();
    const pending = postAuth("/api/auth/sign-in", { username: "a" }, leave.signal, 30);
    leave.abort();
    await expect(pending).rejects.toThrow();
  });

  it("waits as long as it takes when no limit is given", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, user: { role: "dj" } }), { status: 200 }));
    expect(await postAuth("/api/auth/sign-in", { username: "a" }, new AbortController().signal)).toEqual({ kind: "ok", role: "dj" });
  });
});

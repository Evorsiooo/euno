import { afterEach, describe, expect, it, vi } from "vitest";
import { STATION_FALLBACK, applyAppearance, stationFromAnswer } from "../../app/entities/station/station";
import { requestLimit } from "../../app/entities/session/requestLimit";
import { postAuth } from "../../app/features/auth/model/authRequest";
import { bodyFromForm, formFromAnswer } from "../../app/features/station-settings/model/stationForm";

afterEach(() => vi.unstubAllGlobals());

describe("the public station settings answer", () => {
  it("reads the station values", () => {
    const body = { settings: { station: { name: "Radio Test", tagline: "Hi", timeZone: "Europe/Paris", requestTimeoutSeconds: 20 } } };
    expect(stationFromAnswer(body)).toEqual({ ...STATION_FALLBACK, name: "Radio Test", tagline: "Hi", timeZone: "Europe/Paris", requestTimeoutSeconds: 20 });
    const colors = { light: { accent: "#123456" }, dark: { canvas: "#000000" } };
    const look = { settings: { appearance: { colors, themeDefault: "dark" } } };
    expect(stationFromAnswer(look)).toEqual({ ...STATION_FALLBACK, colors, themeDefault: "dark" });
  });

  it("keeps the starting value for anything missing or of the wrong type", () => {
    expect(stationFromAnswer(null)).toEqual(STATION_FALLBACK);
    expect(stationFromAnswer({ settings: { station: { name: "  ", tagline: 3, timeZone: "", requestTimeoutSeconds: 0 } } })).toEqual(STATION_FALLBACK);
    expect(stationFromAnswer({ settings: { station: { name: "Only name" } } })).toEqual({ ...STATION_FALLBACK, name: "Only name" });
    expect(stationFromAnswer({ settings: { station: { tagline: "Only tagline" } } })).toEqual({ ...STATION_FALLBACK, tagline: "Only tagline" });
    expect(stationFromAnswer({ settings: { station: { timeZone: "Asia/Tokyo" } } })).toEqual({ ...STATION_FALLBACK, timeZone: "Asia/Tokyo" });
  });
});

describe("the theme answer", () => {
  it("leaves out unknown names and values that are not colours, and a theme that cannot be read", () => {
    for (const appearance of [{ colors: { light: { accent: "red" }, dark: { nope: "#000000" } } }, { colors: { light: { text: "#ffffff" } } }, { colors: 3 }, { themeDefault: "sepia" }]) {
      expect(stationFromAnswer({ settings: { appearance } })).toEqual(STATION_FALLBACK);
    }
  });
});

describe("putting the look on the page", () => {
  function fakeRoot() {
    let style: { id: string; textContent: string; remove: () => void } | null = null;
    const ownerDocument = {
      getElementById: () => style,
      createElement: () => ({ id: "", textContent: "", remove: () => (style = null) }),
      head: { appendChild: (element: NonNullable<typeof style>) => (style = element) },
    };
    return { css: () => style?.textContent ?? "", root: { ownerDocument, dataset: {} as Record<string, string | undefined> } };
  }

  it("sets the changed colours in plain values and takes them away again", () => {
    const { css, root } = fakeRoot();
    applyAppearance({ ...STATION_FALLBACK, colors: { light: { accent: "#123456" }, dark: {} } }, root as unknown as HTMLElement);
    expect(css()).toContain(':root[data-theme="light"] { --color-accent: #123456;');
    expect(css()).toContain(':root[data-theme="dark"] { --color-accent: #7bc14e;');
    expect(css()).not.toContain("light-dark(");
    expect(css()).not.toContain("--color-canvas");
    applyAppearance(STATION_FALLBACK, root as unknown as HTMLElement);
    expect(css()).toBe("");
  });

  it("forces a chosen theme and leaves the device to decide for system", () => {
    const { root } = fakeRoot();
    applyAppearance({ ...STATION_FALLBACK, themeDefault: "light" }, root as unknown as HTMLElement);
    expect(root.dataset.theme).toBe("light");
    applyAppearance(STATION_FALLBACK, root as unknown as HTMLElement);
    expect(root.dataset.theme).toBeUndefined();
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

  it("gives up exactly when the station's time limit has passed and says unavailable", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", never);
    try {
      let outcome: unknown = null;
      void postAuth("/api/auth/sign-in", { username: "a" }, new AbortController().signal, 20).then((o) => (outcome = o));
      await vi.advanceTimersByTimeAsync(19_999);
      expect(outcome).toBeNull();
      await vi.advanceTimersByTimeAsync(2);
      expect(outcome).toEqual({ kind: "unavailable" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("still rejects, not unavailable, when the person leaves the screen", async () => {
    vi.stubGlobal("fetch", never);
    const leave = new AbortController();
    const pending = postAuth("/api/auth/sign-in", { username: "a" }, leave.signal, 30);
    leave.abort();
    await expect(pending).rejects.toThrow();
  });

  it("waits as long as it takes when no limit is given, and leaves no timer behind", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: true, user: { role: "dj" } }), { status: 200 }));
    try {
      expect(await postAuth("/api/auth/sign-in", { username: "a" }, new AbortController().signal)).toEqual({ kind: "ok", role: "dj" });
      expect(await postAuth("/api/auth/sign-in", { username: "a" }, new AbortController().signal, 20)).toEqual({ kind: "ok", role: "dj" });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("requestLimit", () => {
  it("is already cancelled when the parent is, and tells a time-out from a leave", async () => {
    const parent = new AbortController();
    parent.abort();
    expect(requestLimit(parent.signal, undefined).signal.aborted).toBe(true);
    vi.useFakeTimers();
    try {
      const limit = requestLimit(undefined, 1);
      expect(limit.timedOut()).toBe(false);
      await vi.advanceTimersByTimeAsync(1001);
      expect([limit.signal.aborted, limit.timedOut()]).toEqual([true, true]);
    } finally {
      vi.useRealTimers();
    }
  });
});

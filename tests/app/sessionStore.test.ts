import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSessionForTests, refreshSession, resetSessionForTests, signOut } from "../../app/features/account/model/sessionStore";

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const ADMIN = { ok: true, user: { username: "anna", role: "admin" } };

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

describe("session store", () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    resetSessionForTests();
    storage = memoryStorage();
    vi.stubGlobal("window", { localStorage: storage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks the server once for two places that mount together, and remembers a signed-in browser", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(answer(200, ADMIN)));
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all([refreshSession(), refreshSession()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getSessionForTests()).toEqual({ status: "signed-in", username: "anna", role: "admin" });
    expect(storage.data.get("euno:signed-in")).toBe("1");
  });

  it("forgets the hint when the server says nobody is signed in", async () => {
    storage.setItem("euno:signed-in", "1");
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(answer(401, { ok: false }))));
    await refreshSession();
    expect(getSessionForTests()).toEqual({ status: "signed-out" });
    expect(storage.data.has("euno:signed-in")).toBe(false);
    expect(storage.data.has("euno:listener")).toBe(false);
  });

  it("a network failure is 'unavailable', not signed out", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    await refreshSession();
    expect(getSessionForTests()).toEqual({ status: "unavailable" });
  });

  it("a read that was running when the person signed out cannot sign them back in", async () => {
    let finish: (r: Response) => void = () => undefined;
    const slow = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.endsWith("/session") ? slow : Promise.resolve(answer(200, { ok: true })))));
    const reading = refreshSession();
    await signOut();
    finish(answer(200, ADMIN));
    await reading;
    expect(getSessionForTests()).toEqual({ status: "signed-out" });
    expect(storage.data.has("euno:signed-in")).toBe(false);
  });

  it("signs out on the page even when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("offline"))));
    await signOut();
    expect(getSessionForTests()).toEqual({ status: "signed-out" });
  });

  it("works with storage blocked", async () => {
    vi.stubGlobal("window", { get localStorage(): never { throw new Error("blocked"); } });
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(answer(200, ADMIN))));
    await refreshSession();
    expect(getSessionForTests().status).toBe("signed-in");
    await signOut();
    expect(getSessionForTests().status).toBe("signed-out");
  });
});

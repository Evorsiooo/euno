import type { KeptRelease, ReleaseStore } from "../../worker/lastRelease";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { compareSemver, parseSemver, type Semver } from "../../core/updates/semver";
import { APP_VERSION } from "../../core/updates/version";
import { GitHubReleaseFeed } from "../../platform/adapters/github/GitHubReleaseFeed";
import type { ReleaseInfo } from "../../platform/contracts";
import type { SettingsOf } from "../../platform/settings";
import { UPDATES_GROUP } from "../../platform/settings/updatesGroup";
import { makeUpdatesRuntime } from "../../worker/updates";

const version = (text: string): Semver => {
  const parsed = parseSemver(text);
  if (parsed === null) throw new Error(text);
  return parsed;
};

describe("versions", () => {
  it("orders releases and pre-releases as semver.org does", () => {
    // The example order from semver.org, section 11.
    const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.1", "1.2.0", "2.0.0"];
    for (let i = 1; i < ordered.length; i += 1) {
      expect(Math.sign(compareSemver(version(ordered[i - 1] as string), version(ordered[i] as string)))).toBe(-1);
      expect(Math.sign(compareSemver(version(ordered[i] as string), version(ordered[i - 1] as string)))).toBe(1);
    }
    expect(compareSemver(version("v1.4.0+build.5"), version("1.4.0"))).toBe(0);
  });

  it("refuses text that is not a version", () => {
    for (const text of ["", "1.2", "latest", "1.2.3.4", "v1.2.x"]) expect(parseSemver(text)).toBeNull();
  });

  it("matches the version in package.json", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });
});

const answer = { tag_name: "v1.2.0", name: "Summer", body: "x".repeat(300), html_url: "https://github.com/o/r/releases/tag/v1.2.0", published_at: "2026-10-01T00:00:00Z", draft: false, prerelease: false };
const feed = (respond: () => Response | Promise<Response>, repository = "o/r") => {
  const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(respond()));
  return { fetchFn, latest: () => new GitHubReleaseFeed({ repository, timeoutMs: 1000, maxNotesLength: 100, fetch: fetchFn }).latest() };
};

describe("GitHubReleaseFeed", () => {
  it("asks only for the latest release, with nothing about the station, and cuts long notes", async () => {
    const t = feed(() => Response.json(answer));
    expect(await t.latest()).toEqual({ version: "1.2.0", name: "Summer", notes: "x".repeat(100), url: answer.html_url, publishedAtUtcMs: Date.parse(answer.published_at) });
    const [url, init] = t.fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("https://api.github.com/repos/o/r/releases/latest");
    expect(init).toMatchObject({ method: "GET", credentials: "omit", redirect: "manual", headers: { "user-agent": "euno-update-check" } });
    expect(Object.keys((init?.headers ?? {}) as Record<string, string>)).toEqual(["accept", "user-agent"]);
  });

  it("says there is no release yet when GitHub answers 404", async () => {
    expect(await feed(() => new Response("none", { status: 404 })).latest()).toBe("none");
  });

  it("gives null for every kind of failure or unusable release", async () => {
    const bad: readonly (() => Response | Promise<Response>)[] = [
      () => new Response("no", { status: 403 }),
      () => new Response("slow down", { status: 429 }),
      () => new Response(null, { status: 302, headers: { location: "https://example.com/" } }),
      () => new Response("not json", { status: 200 }),
      () => Response.json({ nothing: true }),
      () => Response.json({ ...answer, draft: true }),
      () => Response.json({ ...answer, prerelease: true }),
      () => Response.json({ ...answer, tag_name: "v1.2.0-rc.1" }),
      () => Response.json({ ...answer, tag_name: "nightly" }),
      () => Response.json({ ...answer, html_url: "http://example.com" }),
      () => Response.json({ ...answer, html_url: "javascript:alert(1)" }),
      () => Promise.reject(new Error("offline")),
    ];
    for (const respond of bad) expect(await feed(respond).latest()).toBeNull();
    const t = feed(() => Response.json(answer), "not a repository");
    expect(await t.latest()).toBeNull();
    expect(t.fetchFn).not.toHaveBeenCalled();
  });
});

const release = (v: string): ReleaseInfo => ({ version: v, name: v, notes: "", url: "https://example.com/r", publishedAtUtcMs: 0 });

function runtime(found: ReleaseInfo | "none" | null | (() => Promise<ReleaseInfo | "none" | null>), changes: Partial<SettingsOf<"updates">> = {}, store?: ReleaseStore, version = "1.0.0") {
  const clock = { now: 0 };
  const settings = { value: { ...UPDATES_GROUP.defaults, ...changes } };
  const latest = vi.fn(typeof found === "function" ? found : () => Promise.resolve(found));
  const updates = makeUpdatesRuntime({ settings: () => Promise.resolve(settings.value), makeFeed: () => ({ latest }), now: () => clock.now, currentVersion: version, ...(store === undefined ? {} : { store }) });
  const check = () => updates.check();
  return { check, latest, clock, settings };
}

describe("update check", () => {
  it("reports a newer release only", async () => {
    expect((await runtime(release("1.1.0")).check()).update?.version).toBe("1.1.0");
    for (const v of ["1.0.0", "0.9.0"]) expect(await runtime(release(v)).check()).toMatchObject({ status: "ok", update: null });
  });

  it("treats no release yet as nothing newer, and keeps it for the normal period", async () => {
    const t = runtime("none", { cacheSeconds: 100, failureCacheSeconds: 30 });
    expect(await t.check()).toMatchObject({ status: "ok", update: null });
    t.clock.now = 99_000;
    await t.check();
    expect(t.latest).toHaveBeenCalledTimes(1);
  });

  it("asks once per period, and sooner after a failure", async () => {
    const good = runtime(release("1.1.0"), { cacheSeconds: 100, failureCacheSeconds: 30 });
    await good.check();
    good.clock.now = 99_000;
    await good.check();
    expect(good.latest).toHaveBeenCalledTimes(1);
    good.clock.now = 100_000;
    await good.check();
    expect(good.latest).toHaveBeenCalledTimes(2);

    const failing = runtime(() => Promise.reject(new Error("offline")), { cacheSeconds: 100, failureCacheSeconds: 30 });
    expect(await failing.check()).toMatchObject({ status: "unknown", update: null });
    failing.clock.now = 29_000;
    await failing.check();
    expect(failing.latest).toHaveBeenCalledTimes(1);
    failing.clock.now = 30_000;
    await failing.check();
    expect(failing.latest).toHaveBeenCalledTimes(2);
  });

  it("shares a saved answer between copies of the server, and shows it when a later check fails", async () => {
    let saved: KeptRelease | null = null;
    const store: ReleaseStore = { read: () => Promise.resolve(saved), write: (kept) => Promise.resolve(void (saved = kept)) };
    const times = { cacheSeconds: 100, failureCacheSeconds: 30 };
    await runtime(release("1.1.0"), times, store).check();

    const other = runtime(null, times, store);
    expect(await other.check()).toMatchObject({ status: "ok", update: { version: "1.1.0" } });
    expect(other.latest).not.toHaveBeenCalled();

    other.clock.now = 100_000;
    expect(await other.check()).toMatchObject({ status: "ok", update: { version: "1.1.0" } });
    expect(other.latest).toHaveBeenCalledTimes(1);

    const updated = runtime(null, times, store, "1.1.0");
    expect(await updated.check()).toMatchObject({ status: "ok", update: null });
    expect(updated.latest).toHaveBeenCalledTimes(1);
  });

  it("still checks when the database cannot be read or written", async () => {
    const broken: ReleaseStore = { read: () => Promise.reject(new Error("down")), write: () => Promise.reject(new Error("down")) };
    expect((await runtime(release("1.1.0"), {}, broken).check()).update?.version).toBe("1.1.0");
  });

  it("shares one outbound call between checks made at once", async () => {
    const t = runtime(release("1.1.0"));
    await Promise.all([t.check(), t.check(), t.check()]);
    expect(t.latest).toHaveBeenCalledTimes(1);
  });

  it("makes no outbound call when switched off, and asks again for another repository", async () => {
    const off = runtime(release("1.1.0"), { checkEnabled: false });
    expect(await off.check()).toMatchObject({ enabled: false, status: "off", update: null });
    expect(off.latest).not.toHaveBeenCalled();

    const t = runtime(release("1.1.0"));
    await t.check();
    t.settings.value = { ...t.settings.value, repository: "me/fork" };
    expect((await t.check()).guideUrl).toBe("https://github.com/me/fork/blob/main/docs/sync-your-repo.md");
    expect(t.latest).toHaveBeenCalledTimes(2);
  });
});

import { describe, expect, it } from "vitest";
import { SourceHostError } from "../../platform/contracts";
import type { InstallJob } from "../../core/install/job";
import { createGitHubInstaller } from "../../worker/install/githubInstaller";
import { CHECK_WORKFLOW } from "../../worker/install/githubPlan";
import { FakeSourceHost, b64 } from "./support/fakeSourceHost";
import { openTestDatabase } from "./support/services";

const UP = "euno/euno";
const MINE = "me/radio";
const WRANGLER = '{\n  // ids\n  "name": "euno",\n  "placement": { "mode": "off" },\n  "d1_databases": [{ "binding": "DB", "database_id": "0000" }]\n}\n';
const V1 = {
  [CHECK_WORKFLOW]: "check",
  ".github/workflows/ci.yml": "ci 1",
  "core/version.ts": "1.0.0",
  "core/old.ts": "old",
  "app/custom/README.md": "yours",
  "wrangler.jsonc": WRANGLER,
  "README.md": "one",
};
const without = (files: Readonly<Record<string, string>>, gone: string) => Object.fromEntries(Object.entries(files).filter(([path]) => path !== gone));
const KEPT = without(V1, "core/old.ts");
const V2 = {
  ...KEPT,
  ".github/workflows/ci.yml": "ci 2",
  "core/version.ts": "1.1.0",
  "core/new.ts": "new",
  "wrangler.jsonc": WRANGLER.replace('"off"', '"smart"'),
};
const OWN = {
  ...V1,
  "wrangler.jsonc": WRANGLER.replace("0000", "mine-1234").replace('"name": "euno",', '"name": "euno",\n  "workers_dev": false,'),
  "app/custom/pages/about.tsx": "my page",
  "STATION.md": "notes",
};
const PASSED = [{ workflow: CHECK_WORKFLOW, state: "passed" as const }];

function setup(own: Readonly<Record<string, string>> = OWN, running = { version: "1.0.0", modules: new Map<string, string>() }) {
  const host = new FakeSourceHost();
  const first = host.push(UP, "v1.0.0", V1, null);
  host.push(UP, "v1.1.0", V2, first);
  host.push(MINE, "main", own, null);
  const db = openTestDatabase();
  let clock = 1_000;
  const make = (now = running) =>
    createGitHubInstaller({
      host,
      repository: MINE,
      database: db,
      running: now,
      now: () => clock,
      tuning: async () => ({ checkStartSeconds: 100, checkTimeoutSeconds: 500, filesPerStep: 1 }),
    });
  const installer = make();
  /** Steps until the job stops changing stage, or reaches `until`. */
  const run = async (until?: InstallJob["stage"]) => {
    let job = await installer.job();
    for (let i = 0; i < 30 && job !== null && job.stage !== until && job.stage !== "failed" && job.stage !== "building" && job.stage !== "done"; i += 1) {
      clock += 1;
      job = await installer.step();
    }
    return job!;
  };
  return { host, installer, make, run, wait: (seconds: number) => (clock += seconds * 1_000) };
}

const update = { version: "1.1.0", repository: UP };

describe("installing an update through the station's repository", () => {
  it("opens a change that keeps the owner's settings and files, and merges it only once the check passes", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    const checking = await t.run("checking");
    expect(checking).toMatchObject({ stage: "checking", link: "https://github.com/me/radio/pull/1" });
    expect(t.host.read(MINE)["core/version.ts"]).toBe("1.0.0");

    // Nothing has reported yet: it waits.
    expect((await t.installer.step())?.stage).toBe("checking");
    t.host.results = [{ workflow: CHECK_WORKFLOW, state: "waiting" }];
    expect((await t.installer.step())?.stage).toBe("checking");

    t.host.results = PASSED;
    expect((await t.run()).stage).toBe("building");
    const merged = t.host.read(MINE);
    expect(merged["core/version.ts"]).toBe("1.1.0");
    expect(merged["core/new.ts"]).toBe("new");
    expect(merged["core/old.ts"]).toBeUndefined();
    expect(merged["app/custom/pages/about.tsx"]).toBe("my page");
    expect(merged["STATION.md"]).toBe("notes");
    // Workflows are left as they are: the key cannot change them.
    expect(merged[".github/workflows/ci.yml"]).toBe("ci 1");
    expect(merged["wrangler.jsonc"]).toContain('"database_id": "mine-1234"');
    expect(merged["wrangler.jsonc"]).toContain('"workers_dev": false');
    expect(merged["wrangler.jsonc"]).toContain('"mode": "smart"');
    expect(t.host.changes[0]?.state).toBe("merged");
  });

  it("is done once the new version is the one running", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    t.host.results = PASSED;
    await t.run();
    expect((await t.make({ version: "1.1.0", modules: new Map() }).job())?.stage).toBe("done");
  });

  it("stops and lists the files both sides changed", async () => {
    const t = setup({ ...OWN, "core/version.ts": "my edit" });
    await t.installer.startUpdate(update);
    expect(await t.run()).toMatchObject({ stage: "failed", reason: "clash", files: ["core/version.ts"] });
    expect(t.host.changes).toHaveLength(0);
  });

  it.each([
    ["a failing check", [{ workflow: CHECK_WORKFLOW, state: "failed" as const }], 0, "check_failed"],
    ["another failing check", [...PASSED, { workflow: null, state: "failed" as const }], 0, "check_failed"],
    ["no check at all", [], 101, "no_check"],
    ["only a skipped check", [{ workflow: CHECK_WORKFLOW, state: "skipped" as const }], 101, "no_check"],
    ["some other success but no station check", [{ workflow: null, state: "passed" as const }], 101, "no_check"],
    ["a check that never ends", [{ workflow: CHECK_WORKFLOW, state: "waiting" as const }], 501, "check_slow"],
  ])("does not merge on %s", async (_name, results, seconds, reason) => {
    const t = setup();
    await t.installer.startUpdate(update);
    await t.run("checking");
    t.host.results = results;
    t.wait(seconds);
    expect(await t.installer.step()).toMatchObject({ stage: "failed", reason });
    expect(t.host.read(MINE)["core/version.ts"]).toBe("1.0.0");
    // Nothing that did not pass is left open to be merged by mistake.
    expect(t.host.changes[0]?.state).toBe("closed");
  });

  it("does not merge when the station's repository moved during the check", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    await t.run("checking");
    t.host.push(MINE, "main", { ...OWN, "STATION.md": "changed" });
    t.host.results = PASSED;
    expect(await t.run()).toMatchObject({ stage: "failed", reason: "moved" });
    expect(t.host.read(MINE)["core/version.ts"]).toBe("1.0.0");
    expect(t.host.changes[0]?.state).toBe("closed");
  });

  it("knows it merged when the answer to the merge was lost", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    await t.run("checking");
    t.host.results = PASSED;
    const merge = t.host.merge.bind(t.host);
    t.host.merge = async (...args) => {
      await merge(...args);
      t.host.merge = merge;
      throw new SourceHostError("unavailable", "no answer");
    };
    expect((await t.run()).stage).toBe("building");
    expect(t.host.read(MINE)["core/version.ts"]).toBe("1.1.0");
  });

  it("tries again after opening the change failed half way", async () => {
    const t = setup();
    const open = t.host.openChange.bind(t.host);
    t.host.openChange = async () => {
      t.host.openChange = open;
      throw new SourceHostError("unavailable", "no answer");
    };
    await t.installer.startUpdate(update);
    t.host.results = PASSED;
    expect((await t.run()).stage).toBe("building");
    expect(t.host.changes).toHaveLength(1);
  });

  it("cannot be stopped while it merges, and closes what a stopped step had opened", async () => {
    const merging = setup();
    await merging.installer.startUpdate(update);
    await merging.run("checking");
    merging.host.results = PASSED;
    await merging.run("merging");
    await merging.installer.cancel();
    expect((await merging.installer.job())?.stage).toBe("merging");

    const opening = setup();
    const open = opening.host.openChange.bind(opening.host);
    opening.host.openChange = async (...args) => {
      await opening.installer.cancel();
      return open(...args);
    };
    await opening.installer.startUpdate(update);
    await opening.run("checking");
    expect(await opening.installer.job()).toBeNull();
    expect(opening.host.changes.map((change) => change.state)).toEqual(["closed"]);
  });

  it("builds on the newest Euno commit in the copy's history, not only on its version's tag", async () => {
    const t = setup();
    // Unreleased work the owner synced by hand: newer than 1.0.0, and part of 1.1.0.
    const between = t.host.push(UP, "main", { ...V1, "README.md": "two" }, t.host.refs.get(`${UP}@v1.0.0`));
    t.host.push(UP, "v1.1.0", { ...V2, "README.md": "three" }, between);
    t.host.push(MINE, "main", { ...V1, "README.md": "two" }, null);
    const mine = t.host.commits.get(MINE)!;
    mine.set(between, t.host.commits.get(UP)!.get(between)!);
    mine.set(t.host.refs.get(`${MINE}@main`)!, { tree: mine.get(t.host.refs.get(`${MINE}@main`)!)!.tree, parent: between });
    await t.installer.startUpdate(update);
    t.host.results = PASSED;
    expect((await t.run()).stage).toBe("building");
    expect(t.host.read(MINE)["README.md"]).toBe("three");
  });

  it("says so when there is no release to compare with, when the copy lacks the check, and when the key is refused", async () => {
    const none = setup(OWN, { version: "0.9.0", modules: new Map() });
    await none.installer.startUpdate(update);
    expect(await none.run()).toMatchObject({ reason: "no_base" });

    const old = setup(without(OWN, CHECK_WORKFLOW));
    expect(await old.installer.check()).toBe("no_check_file");
    await old.installer.startUpdate(update);
    expect(await old.run()).toMatchObject({ reason: "no_check_file" });

    const refused = setup();
    refused.host.refuses = true;
    expect(await refused.installer.check()).toBe("refused");
    await refused.installer.startUpdate(update);
    expect(await refused.run()).toMatchObject({ reason: "refused" });
  });

  it("takes one install at a time, lets only one request work on it, and can be stopped", async () => {
    const t = setup();
    await t.installer.startUpdate(update);
    expect(await t.installer.startUpdate(update)).toBe("busy");
    const [a, b] = await Promise.all([t.installer.step(), t.installer.step()]);
    expect([a?.stage, b?.stage].sort()).toEqual(["copying", "preparing"]);
    await t.run("checking");
    await t.installer.cancel();
    expect(await t.installer.job()).toBeNull();
    expect(t.host.changes[0]?.state).toBe("closed");
    expect(await t.installer.startUpdate(update)).not.toBe("busy");
  });
});

describe("adding a module through the station's repository", () => {
  const module = {
    id: "clock",
    version: "2",
    files: [
      { path: "manifest.ts", content: b64("new manifest") },
      { path: "server/index.ts", content: b64("server") },
    ],
  };

  it("replaces the module's folder and nothing else", async () => {
    const t = setup({ ...OWN, "modules/clock/manifest.ts": "old manifest", "modules/clock/stale.ts": "stale", "modules/clock-two/manifest.ts": "other" });
    t.host.results = PASSED;
    await t.installer.startModule(module);
    expect((await t.run()).stage).toBe("building");
    const files = t.host.read(MINE);
    expect(files["modules/clock/manifest.ts"]).toBe("new manifest");
    expect(files["modules/clock/server/index.ts"]).toBe("server");
    expect(files["modules/clock/stale.ts"]).toBeUndefined();
    expect(files["modules/clock-two/manifest.ts"]).toBe("other");
    expect((await t.make({ version: "1.0.0", modules: new Map([["clock", "1"]]) }).job())?.stage).toBe("building");
    expect((await t.make({ version: "1.0.0", modules: new Map([["clock", "2"]]) }).job())?.stage).toBe("done");
  });
});

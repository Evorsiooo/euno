import { describe, expect, it, vi } from "vitest";
import { GitHubSourceHost } from "../../platform/adapters/github/GitHubSourceHost";

const SHA = "a".repeat(40);

function host(answer: (url: string) => Response) {
  const fetch = vi.fn(async (...args: Parameters<typeof globalThis.fetch>) => answer(args[0] instanceof Request ? args[0].url : args[0].toString()));
  return { fetch, host: new GitHubSourceHost({ token: "secret-key", timeoutMs: 1_000, fetch }) };
}

describe("GitHub as the station's repository", () => {
  it("sends the key only to api.github.com, and follows no redirect", async () => {
    const t = host(() => Response.json({ default_branch: "main" }));
    expect(await t.host.defaultBranch("me/radio")).toBe("main");
    const [url, init] = t.fetch.mock.calls[0]!;
    expect(url).toBe("https://api.github.com/repos/me/radio");
    expect(init).toMatchObject({ redirect: "manual", headers: { authorization: "Bearer secret-key" } });
  });

  it.each([
    [401, {}, "refused"],
    [403, {}, "refused"],
    [404, {}, "refused"],
    [403, { "x-ratelimit-remaining": "0" }, "unavailable"],
    [429, {}, "unavailable"],
    [500, {}, "unavailable"],
    [302, {}, "unavailable"],
  ])("reads status %i %o as %s", async (status, headers, kind) => {
    await expect(host(() => new Response(null, { status, headers })).host.defaultBranch("me/radio")).rejects.toMatchObject({ kind });
  });

  it("reads workflow runs and statuses as checks", async () => {
    const t = host((url) =>
      url.includes("/actions/runs")
        ? Response.json({
            workflow_runs: [
              { path: ".github/workflows/station-check.yml", status: "completed", conclusion: "success" },
              { path: ".github/workflows/ci.yml@main", status: "completed", conclusion: "skipped" },
              { path: "x.yml", status: "queued", conclusion: null },
              { path: "y.yml", status: "completed", conclusion: "cancelled" },
            ],
          })
        : Response.json({ statuses: [{ state: "pending" }, { state: "error" }] }),
    );
    expect((await t.host.checks("me/radio", SHA)).map((check) => check.state)).toEqual(["passed", "skipped", "waiting", "failed", "waiting", "failed"]);
  });

  it("does not use a file list that was cut short", async () => {
    await expect(host(() => Response.json({ truncated: true, tree: [] })).host.files("me/radio", SHA)).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("merges only the commit that was checked", async () => {
    const t = host(() => new Response(null, { status: 409 }));
    expect(await t.host.merge("me/radio", 3, SHA)).toBe(false);
    expect(JSON.parse(t.fetch.mock.calls[0]![1]!.body as string)).toEqual({ sha: SHA, merge_method: "merge" });
  });
});

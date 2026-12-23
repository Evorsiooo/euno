import { describe, expect, it } from "vitest";
import { BRANCH, CONTEXT, SENTENCE, checkPullRequest, githubApi, pullNumbers, type Api } from "../../scripts/cla-check.mjs";

const OWNER = { id: 1, login: "owner", type: "User" };
const ANA = { id: 2, login: "ana", type: "User" };
const BOB = { id: 3, login: "bob", type: "User" };

type Signature = { id: number; version: string };
type Comment = { id: number; user: typeof OWNER; body: string };

/** A small stand-in for the parts of GitHub the check uses. */
function fakeGitHub(options: { author?: typeof OWNER; commitAuthors?: (typeof OWNER | null)[] } = {}) {
  const author = options.author ?? ANA;
  const commitAuthors = options.commitAuthors ?? [author];
  const state = {
    comments: [] as Comment[],
    statuses: [] as { state: string; context: string }[],
    signatures: null as null | Signature[],
    branch: false,
    version: "v1",
  };
  const content = () => Buffer.from(JSON.stringify(state.signatures)).toString("base64");
  const routes: Record<string, (body: unknown) => unknown> = {
    "GET /pulls/7": () => ({
      state: "open",
      user: author,
      commits: commitAuthors.length,
      head: { sha: "head" },
      base: { repo: { owner: OWNER } },
    }),
    "GET /pulls/7/commits": () => commitAuthors.map((a, i) => ({ sha: `${i}abcdefgh`, author: a })),
    "GET /contents/CLA.md": () => ({ sha: state.version }),
    "GET /issues/7/comments": () => state.comments,
    "POST /issues/7/comments": (body) => {
      const bot = { id: 9, login: "bot", type: "Bot" };
      state.comments.push({ id: 100, user: bot, body: (body as { body: string }).body });
      return {};
    },
    "GET /contents/signatures.json": () => (state.signatures ? { sha: "s", content: content() } : null),
    "PUT /contents/signatures.json": (body) => {
      const input = body as { content: string; branch: string };
      expect(input.branch).toBe(BRANCH);
      state.signatures = JSON.parse(Buffer.from(input.content, "base64").toString("utf8")) as Signature[];
      return {};
    },
    [`GET /git/ref/heads/${BRANCH}`]: () => (state.branch ? {} : null),
    "GET ": () => ({ default_branch: "main" }),
    "GET /git/ref/heads/main": () => ({ object: { sha: "m" } }),
    "POST /git/refs": () => {
      state.branch = true;
      return {};
    },
    "POST /statuses/head": (body) => {
      state.statuses.push(body as { state: string; context: string });
      return {};
    },
  };
  const api: Api = async (method, path, body) => {
    const route = routes[`${method} ${path.split("?")[0]}`];
    if (!route) throw new Error(`Unexpected ${method} ${path}`);
    return route(body);
  };
  const run = () => checkPullRequest({ api, repository: "o/r", number: 7 });
  const say = (user: typeof OWNER, text: string) => state.comments.push({ id: state.comments.length + 1, user, body: text });
  return { state, run, say };
}

describe("contributor agreement check", () => {
  it("asks once and fails until the sentence is written", async () => {
    const github = fakeGitHub();
    await expect(github.run()).resolves.toEqual({ state: "failure", missing: ["ana"] });
    await github.run();
    expect(github.state.comments).toHaveLength(1);
    expect(github.state.comments[0]?.body).toContain(SENTENCE);
    expect(github.state.statuses.at(-1)).toMatchObject({ state: "failure", context: CONTEXT });
  });

  it("records an acceptance and does not ask that person again", async () => {
    const github = fakeGitHub();
    github.say(ANA, `  ${SENTENCE}\n`);
    await expect(github.run()).resolves.toEqual({ state: "success", missing: [] });
    github.state.comments.length = 0;
    await expect(github.run()).resolves.toEqual({ state: "success", missing: [] });
    expect(github.state.signatures).toHaveLength(1);
    expect(github.state.comments).toHaveLength(0);
  });

  it("asks again when the agreement changes", async () => {
    const github = fakeGitHub();
    github.say(ANA, SENTENCE);
    await github.run();
    github.state.version = "v2";
    github.state.comments.length = 0;
    await expect(github.run()).resolves.toMatchObject({ state: "failure" });
  });

  it("needs every commit author, and nobody can accept for another", async () => {
    const github = fakeGitHub({ commitAuthors: [ANA, BOB] });
    github.say(ANA, SENTENCE);
    github.say(OWNER, SENTENCE);
    await expect(github.run()).resolves.toEqual({ state: "failure", missing: ["bob"] });
  });

  it("does not count a quoted or partial sentence", async () => {
    const github = fakeGitHub();
    github.say(ANA, `> ${SENTENCE}`);
    github.say(ANA, "I accept.");
    await expect(github.run()).resolves.toMatchObject({ state: "failure" });
  });

  it("passes the owner and bots without asking", async () => {
    const github = fakeGitHub({ author: OWNER, commitAuthors: [OWNER, { id: 4, login: "dep", type: "Bot" }] });
    await expect(github.run()).resolves.toEqual({ state: "success", missing: [] });
    expect(github.state.comments).toHaveLength(0);
  });

  it("fails when a commit cannot be tied to an account", async () => {
    const github = fakeGitHub({ author: OWNER, commitAuthors: [null] });
    await expect(github.run()).resolves.toMatchObject({ state: "failure" });
  });

  it("finds the pull request of a CI run by its branch, or takes the commented one", async () => {
    const asked: string[] = [];
    const api: Api = async (_method, path) => {
      asked.push(path);
      return [{ number: 7 }];
    };
    const run = { workflow_run: { head_branch: "a&b", head_repository: { owner: { login: "ana" } } } };
    await expect(pullNumbers(api, run)).resolves.toEqual([7]);
    expect(asked).toEqual(["/pulls?state=open&head=ana%3Aa%26b&per_page=100"]);
    await expect(pullNumbers(api, { issue: { number: 3 } })).resolves.toEqual([3]);
  });

  it("the client reads a 404 as nothing and reports other failures", async () => {
    const answer = (status: number) => githubApi("t", "o/r", async () => new Response("{}", { status }));
    await expect(answer(404)("GET", "/x")).resolves.toBeNull();
    await expect(answer(403)("GET", "/x")).rejects.toThrow("403");
  });
});

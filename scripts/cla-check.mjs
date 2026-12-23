/**
 * The contributor agreement check (CONTRIBUTING.md, CLA.md), run by .github/workflows/cla.yml.
 * It runs from the default branch only and never runs code from the pull request.
 *
 * A person accepts by writing the sentence below as a comment on their pull request. Acceptances are kept in
 * signatures.json on their own branch, with the version of CLA.md accepted, so each person is asked once.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const SENTENCE = "I have read the contributor agreement (CLA.md) and I accept it.";
export const CONTEXT = "Contributor agreement";
export const BRANCH = "cla-signatures";
const FILE = "signatures.json";
const MARKER = "<!-- contributor-agreement -->";
/** GitHub lists at most this many commits of one pull request. */
const MAX_COMMITS = 250;
const WRITE_ATTEMPTS = 5;

/** A GitHub REST client: returns the JSON body, `null` for a 404, and throws on any other failure. */
export function githubApi(token, repository, fetchImpl = fetch) {
  return async (method, path, body) => {
    const response = await fetchImpl(`https://api.github.com/repos/${repository}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "user-agent": "cla-check",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status === 404 && method === "GET") return null;
    if (!response.ok) {
      const error = new Error(`GitHub ${method} ${path} answered ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  };
}

async function listAll(api, path) {
  const items = [];
  for (let page = 1; ; page += 1) {
    const batch = await api("GET", `${path}?per_page=100&page=${page}`);
    items.push(...(batch ?? []));
    if ((batch ?? []).length < 100) return items;
  }
}

/** Everyone who must have accepted: the author of the pull request and of each of its commits. */
export function contributors(pull, commits) {
  const ownerId = pull.base.repo.owner.id;
  const people = new Map();
  const unknown = [];
  const add = (user) => {
    if (user.id !== ownerId && user.type !== "Bot") people.set(user.id, user.login);
  };
  add(pull.user);
  for (const commit of commits) {
    if (commit.author) add(commit.author);
    else unknown.push(commit.sha.slice(0, 7));
  }
  return { people, unknown };
}

async function readSignatures(api) {
  const file = await api("GET", `/contents/${FILE}?ref=${BRANCH}`);
  if (!file) return { signatures: [], sha: undefined };
  return { signatures: JSON.parse(Buffer.from(file.content, "base64").toString("utf8")), sha: file.sha };
}

async function ensureBranch(api) {
  if (await api("GET", `/git/ref/heads/${BRANCH}`)) return;
  const repo = await api("GET", "");
  const head = await api("GET", `/git/ref/heads/${repo.default_branch}`);
  await api("POST", "/git/refs", { ref: `refs/heads/${BRANCH}`, sha: head.object.sha });
}

const has = (signatures, id, version) => signatures.some((s) => s.id === id && s.version === version);

/** Adds the new acceptances, reading again if another run wrote the file first. Returns all acceptances. */
async function record(api, fresh) {
  await ensureBranch(api);
  for (let attempt = 1; ; attempt += 1) {
    const { signatures, sha } = await readSignatures(api);
    const missing = fresh.filter((s) => !has(signatures, s.id, s.version));
    if (missing.length === 0) return signatures;
    const next = [...signatures, ...missing];
    try {
      await api("PUT", `/contents/${FILE}`, {
        message: `Contributor agreement accepted by ${missing.map((s) => s.login).join(", ")}`,
        content: Buffer.from(`${JSON.stringify(next, null, 2)}\n`).toString("base64"),
        branch: BRANCH,
        sha,
      });
      return next;
    } catch (error) {
      if (attempt >= WRITE_ATTEMPTS || (error.status !== 409 && error.status !== 422)) throw error;
    }
  }
}

function askText(repository, logins) {
  const names = logins.map((login) => `@${login}`).join(", ");
  return [
    MARKER,
    `Thank you for the change. Before it can be merged, ${names} must accept the [contributor agreement](https://github.com/${repository}/blob/HEAD/CLA.md). You keep your copyright.`,
    "",
    "To accept, write this sentence as a comment here:",
    "",
    `> ${SENTENCE}`,
  ].join("\n");
}

/** Checks one pull request, records new acceptances and sets the result on its latest commit. */
export async function checkPullRequest({ api, repository, number, now = () => new Date() }) {
  const pull = await api("GET", `/pulls/${number}`);
  if (!pull || pull.state !== "open") return { state: "skipped", missing: [] };

  const setStatus = (state, description) =>
    api("POST", `/statuses/${pull.head.sha}`, { state, context: CONTEXT, description });

  if (pull.commits > MAX_COMMITS) {
    await setStatus("failure", "Too many commits to check. Please split this pull request.");
    return { state: "failure", missing: [] };
  }
  const commits = await listAll(api, `/pulls/${number}/commits`);
  const { people, unknown } = contributors(pull, commits);
  const version = (await api("GET", "/contents/CLA.md")).sha;
  const comments = await listAll(api, `/issues/${number}/comments`);

  let { signatures } = await readSignatures(api);
  const fresh = new Map();
  for (const comment of comments) {
    const id = comment.user.id;
    if (comment.body.trim() !== SENTENCE || !people.has(id) || has(signatures, id, version)) continue;
    fresh.set(id, { id, login: comment.user.login, version, pull: number, comment: comment.id, at: now().toISOString() });
  }
  if (fresh.size > 0) signatures = await record(api, [...fresh.values()]);

  const missing = [...people].filter(([id]) => !has(signatures, id, version)).map(([, login]) => login);
  if (missing.length > 0 && !comments.some((c) => c.user.type === "Bot" && c.body.startsWith(MARKER))) {
    await api("POST", `/issues/${number}/comments`, { body: askText(repository, missing) });
  }
  if (unknown.length > 0) {
    await setStatus("failure", "A commit's email is not linked to a GitHub account.");
    return { state: "failure", missing };
  }
  const state = missing.length > 0 ? "failure" : "success";
  await setStatus(state, state === "success" ? "Accepted." : "Waiting for the contributor agreement to be accepted.");
  return { state, missing };
}

/** The pull requests an event is about: the commented one, or those open from the branch CI ran for. */
export async function pullNumbers(api, event) {
  if (event.issue) return [event.issue.number];
  const run = event.workflow_run;
  // A pull request from a fork is not listed in the event itself, so it is looked up by its branch.
  const head = encodeURIComponent(`${run.head_repository.owner.login}:${run.head_branch}`);
  const pulls = await api("GET", `/pulls?state=open&head=${head}&per_page=100`);
  return (pulls ?? []).map((pull) => pull.number);
}

async function main() {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_EVENT_PATH } = process.env;
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
  const api = githubApi(GITHUB_TOKEN, GITHUB_REPOSITORY);
  for (const number of await pullNumbers(api, event)) {
    const result = await checkPullRequest({ api, repository: GITHUB_REPOSITORY, number });
    console.log(`Contributor agreement, #${number}: ${result.state} ${result.missing.join(" ")}`.trim());
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

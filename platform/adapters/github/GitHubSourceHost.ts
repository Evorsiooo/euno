import { z } from "zod";
import { SourceHostError, type SourceChange, type SourceCheck, type SourceCommit, type SourceFile, type SourceHost, type SourceTreeEntry } from "../../contracts";

export interface GitHubSourceHostOptions {
  /** A fine-grained key. It is sent to api.github.com and nowhere else. */
  readonly token: string;
  readonly timeoutMs: number;
  /** Replaceable for tests. */
  readonly fetch?: typeof fetch;
}

const sha = z.string().regex(/^[0-9a-f]{40,64}$/);
const withSha = z.object({ sha });
const commitAnswer = z.object({ sha, commit: z.object({ tree: withSha }) });
const treeAnswer = z.object({ truncated: z.boolean(), tree: z.array(z.object({ path: z.string(), mode: z.string(), type: z.string(), sha })) });
const changeAnswer = z.object({ number: z.number().int(), html_url: z.string().startsWith("https://github.com/") });
const runsAnswer = z.object({ workflow_runs: z.array(z.object({ path: z.string(), status: z.string().nullable(), conclusion: z.string().nullable() })) });
const statusAnswer = z.object({ statuses: z.array(z.object({ state: z.string() })) });

function runState(status: string | null, conclusion: string | null): SourceCheck["state"] {
  if (status !== "completed") return "waiting";
  if (conclusion === "success") return "passed";
  return conclusion === "skipped" || conclusion === "neutral" ? "skipped" : "failed";
}

const statusState = (state: string): SourceCheck["state"] => (state === "success" ? "passed" : state === "pending" ? "waiting" : "failed");

/** GitHub's REST API (https://docs.github.com/en/rest, read 2026-12-26). */
export class GitHubSourceHost implements SourceHost {
  constructor(private readonly options: GitHubSourceHostOptions) {}

  private async call(method: string, path: string, body?: unknown): Promise<Response> {
    try {
      return await (this.options.fetch ?? fetch)(`https://api.github.com/repos/${path}`, {
        method,
        headers: {
          accept: "application/vnd.github+json",
          authorization: `Bearer ${this.options.token}`,
          "user-agent": "euno-install",
          "x-github-api-version": "2022-11-28",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // Workers takes only "follow" and "manual". A redirect is then an answer that is not a success.
        redirect: "manual",
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch {
      throw new SourceHostError("unavailable", `${method} got no answer`);
    }
  }

  private async read<T>(shape: z.ZodType<T>, method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.call(method, path, body);
    if (!response.ok) throw failure(method, response);
    const parsed = shape.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new SourceHostError("unavailable", `${method} got an answer that is not understood`);
    return parsed.data;
  }

  async commit(repository: string, ref: string): Promise<SourceCommit | null> {
    const response = await this.call("GET", `${repository}/commits/${encodeURIComponent(ref)}`);
    // 422 is GitHub's answer for a commit id it does not have, 404 for an unknown name.
    if (response.status === 404 || response.status === 422) return null;
    if (!response.ok) throw failure("GET", response);
    const parsed = commitAnswer.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new SourceHostError("unavailable", "GET got an answer that is not understood");
    return { sha: parsed.data.sha, tree: parsed.data.commit.tree.sha };
  }

  async defaultBranch(repository: string): Promise<string> {
    return (await this.read(z.object({ default_branch: z.string() }), "GET", repository)).default_branch;
  }

  async history(repository: string, branch: string, count: number): Promise<readonly string[]> {
    const list = await this.read(z.array(withSha), "GET", `${repository}/commits?sha=${encodeURIComponent(branch)}&per_page=${count}`);
    return list.map((commit) => commit.sha);
  }

  async isAhead(repository: string, base: string, head: string): Promise<boolean> {
    const answer = await this.read(z.object({ status: z.string() }), "GET", `${repository}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=1`);
    return answer.status === "ahead";
  }

  async files(repository: string, tree: string): Promise<readonly SourceFile[]> {
    const answer = await this.read(treeAnswer, "GET", `${repository}/git/trees/${tree}?recursive=1`);
    if (answer.truncated) throw new SourceHostError("unavailable", "the file list is too long");
    return answer.tree.filter((entry) => entry.type === "blob").map(({ path, mode, sha: id }) => ({ path, mode, sha: id }));
  }

  async readFile(repository: string, id: string): Promise<string> {
    const answer = await this.read(z.object({ content: z.string(), encoding: z.literal("base64") }), "GET", `${repository}/git/blobs/${id}`);
    return answer.content.replace(/\s/g, "");
  }

  async writeFile(repository: string, content: string): Promise<string> {
    return (await this.read(withSha, "POST", `${repository}/git/blobs`, { content, encoding: "base64" })).sha;
  }

  async writeTree(repository: string, base: string, entries: readonly SourceTreeEntry[]): Promise<string> {
    const tree = entries.map(({ path, mode, file }) => ({ path, mode, type: "blob", ...(file === null ? { sha: null } : "sha" in file ? { sha: file.sha } : { content: file.text }) }));
    return (await this.read(withSha, "POST", `${repository}/git/trees`, { base_tree: base, tree })).sha;
  }

  async writeCommit(repository: string, message: string, tree: string, parent: string): Promise<string> {
    return (await this.read(withSha, "POST", `${repository}/git/commits`, { message, tree, parents: [parent] })).sha;
  }

  async createBranch(repository: string, branch: string, commit: string): Promise<void> {
    await this.read(z.unknown(), "POST", `${repository}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit });
  }

  async deleteBranch(repository: string, branch: string): Promise<void> {
    const response = await this.call("DELETE", `${repository}/git/refs/heads/${branch}`);
    if (!response.ok && response.status !== 404 && response.status !== 422) throw failure("DELETE", response);
  }

  async openChange(repository: string, options: { branch: string; into: string; title: string; body: string }): Promise<SourceChange> {
    const answer = await this.read(changeAnswer, "POST", `${repository}/pulls`, { head: options.branch, base: options.into, title: options.title, body: options.body });
    return { number: answer.number, url: answer.html_url };
  }

  async closeChange(repository: string, number: number): Promise<void> {
    await this.read(z.unknown(), "PATCH", `${repository}/pulls/${number}`, { state: "closed" });
  }

  async checks(repository: string, commit: string): Promise<readonly SourceCheck[]> {
    // Fine-grained keys cannot call the Checks API, so these are workflow runs and commit statuses.
    const runs = await this.read(runsAnswer, "GET", `${repository}/actions/runs?head_sha=${commit}&per_page=100`);
    const statuses = await this.read(statusAnswer, "GET", `${repository}/commits/${commit}/status?per_page=100`);
    return [
      ...runs.workflow_runs.map((run) => ({ workflow: run.path.split("@")[0] ?? run.path, state: runState(run.status, run.conclusion) })),
      ...statuses.statuses.map((status) => ({ workflow: null, state: statusState(status.state) })),
    ];
  }

  async merge(repository: string, number: number, head: string): Promise<boolean> {
    const response = await this.call("PUT", `${repository}/pulls/${number}/merge`, { sha: head, merge_method: "merge" });
    // 405: not mergeable. 409: the change no longer holds `head`.
    if (response.status === 405 || response.status === 409) return false;
    if (!response.ok) throw failure("PUT", response);
    return true;
  }
}

function failure(method: string, response: Response): SourceHostError {
  // A 403 with nothing left in the hour's allowance is a wait, not a bad key.
  const limited = response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0";
  const refused = !limited && [401, 403, 404].includes(response.status);
  return new SourceHostError(refused ? "refused" : "unavailable", `${method} answered ${response.status}`);
}

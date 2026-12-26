import { createHash } from "node:crypto";
import { SourceHostError, type SourceCheck, type SourceHost, type SourceTreeEntry } from "../../../platform/contracts";

type Tree = ReadonlyMap<string, string>;
interface Commit {
  readonly tree: string;
  readonly parent: string | null;
}

export const b64 = (text: string): string => Buffer.from(text).toString("base64");
export const unb64 = (content: string): string => Buffer.from(content, "base64").toString();
const hash = (text: string): string => createHash("sha1").update(text).digest("hex");

/** Repositories in memory, behaving as far as an install needs: content-addressed files, branches, changes and checks. */
export class FakeSourceHost implements SourceHost {
  readonly blobs = new Map<string, Map<string, string>>();
  readonly trees = new Map<string, Tree>();
  readonly commits = new Map<string, Map<string, Commit>>();
  readonly refs = new Map<string, string>();
  readonly changes: { repository: string; branch: string; into: string; title: string; state: "open" | "closed" | "merged" }[] = [];
  /** What the checks of any commit say. */
  results: SourceCheck[] = [];
  refuses = false;

  private guard(): void {
    if (this.refuses) throw new SourceHostError("refused", "no");
  }
  private kept(map: Map<string, Map<string, string>>, repository: string) {
    const found = map.get(repository) ?? new Map<string, string>();
    map.set(repository, found);
    return found;
  }
  private log(repository: string) {
    const found = this.commits.get(repository) ?? new Map<string, Commit>();
    this.commits.set(repository, found);
    return found;
  }
  private put(repository: string, content: string): string {
    const sha = hash(content);
    this.kept(this.blobs, repository).set(sha, content);
    return sha;
  }
  private tree(entries: Tree): string {
    const id = hash(JSON.stringify([...entries].sort()));
    this.trees.set(id, entries);
    return id;
  }

  /** Puts files on a branch, as a push would; a `v…` name stands for a release tag. */
  push(repository: string, ref: string, files: Readonly<Record<string, string>>, parent: string | null = this.refs.get(`${repository}@${ref}`) ?? null): string {
    const tree = this.tree(new Map(Object.entries(files).map(([path, text]) => [path, this.put(repository, b64(text))])));
    const sha = hash(`${tree}:${parent ?? ""}`);
    this.log(repository).set(sha, { tree, parent });
    this.refs.set(`${repository}@${ref}`, sha);
    return sha;
  }

  /** The files of a branch as text. */
  read(repository: string, ref = "main"): Record<string, string> {
    const commit = this.log(repository).get(this.refs.get(`${repository}@${ref}`)!)!;
    return Object.fromEntries([...this.trees.get(commit.tree)!].map(([path, sha]) => [path, unb64(this.kept(this.blobs, repository).get(sha)!)]));
  }

  async commit(repository: string, ref: string) {
    this.guard();
    const sha = this.refs.get(`${repository}@${ref}`) ?? ref;
    const found = this.log(repository).get(sha);
    return found === undefined ? null : { sha, tree: found.tree };
  }
  async defaultBranch() {
    this.guard();
    return "main";
  }
  async history(repository: string, branch: string, count: number) {
    const ids: string[] = [];
    for (let at: string | null | undefined = this.refs.get(`${repository}@${branch}`); at != null && ids.length < count; at = this.log(repository).get(at)?.parent) ids.push(at);
    return ids;
  }
  async isAhead(repository: string, base: string, head: string) {
    for (let at: string | null | undefined = this.log(repository).get(head)?.parent; at != null; at = this.log(repository).get(at)?.parent) if (at === base) return true;
    return false;
  }
  async files(_repository: string, tree: string) {
    return [...this.trees.get(tree)!].map(([path, sha]) => ({ path, sha, mode: "100644" }));
  }
  async readFile(repository: string, sha: string) {
    return this.kept(this.blobs, repository).get(sha)!;
  }
  async writeFile(repository: string, content: string) {
    return this.put(repository, content);
  }
  async writeTree(repository: string, base: string, entries: readonly SourceTreeEntry[]) {
    const next = new Map(this.trees.get(base));
    for (const { path, file } of entries) {
      if (file === null) next.delete(path);
      else if ("text" in file) next.set(path, this.put(repository, b64(file.text)));
      else {
        if (!this.kept(this.blobs, repository).has(file.sha)) throw new Error(`${path} was never copied`);
        next.set(path, file.sha);
      }
    }
    return this.tree(next);
  }
  async writeCommit(repository: string, message: string, tree: string, parent: string) {
    const sha = hash(`${message}:${tree}:${parent}`);
    this.log(repository).set(sha, { tree, parent });
    return sha;
  }
  async createBranch(repository: string, branch: string, commit: string) {
    if (this.refs.has(`${repository}@${branch}`)) throw new SourceHostError("unavailable", "the branch exists");
    this.refs.set(`${repository}@${branch}`, commit);
  }
  async deleteBranch(repository: string, branch: string) {
    this.refs.delete(`${repository}@${branch}`);
  }
  async openChange(repository: string, { branch, into, title }: { branch: string; into: string; title: string; body: string }) {
    this.changes.push({ repository, branch, into, title, state: "open" });
    return { number: this.changes.length, url: `https://github.com/${repository}/pull/${this.changes.length}` };
  }
  async closeChange(_repository: string, number: number) {
    this.changes[number - 1]!.state = "closed";
  }
  async checks() {
    this.guard();
    return this.results;
  }
  async merge(repository: string, number: number, head: string) {
    const change = this.changes[number - 1]!;
    if (this.refs.get(`${repository}@${change.branch}`) !== head) return false;
    this.refs.set(`${repository}@${change.into}`, head);
    change.state = "merged";
    return true;
  }
}

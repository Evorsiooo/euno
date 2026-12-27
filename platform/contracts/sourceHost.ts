/**
 * The service that keeps a station's copy of the code, as installing from Admin needs it: read files, open a change,
 * see whether the checks passed, merge it. Built for GitHub.
 */
export interface SourceFile {
  readonly path: string;
  /** Git's fingerprint of the content: the same content has the same one in every repository. */
  readonly sha: string;
  readonly mode: string;
}

export interface SourceCommit {
  readonly sha: string;
  readonly tree: string;
}

export interface SourceTreeEntry {
  readonly path: string;
  readonly mode: string;
  /** An existing file's content by fingerprint, new text, or `null` to remove the file. */
  readonly file: { readonly sha: string } | { readonly text: string } | null;
}

export interface SourceCheck {
  /** The workflow file, for a workflow run; `null` for a status posted by another service. */
  readonly workflow: string | null;
  readonly state: "waiting" | "passed" | "failed" | "skipped";
}

export interface SourceChange {
  readonly number: number;
  readonly url: string;
}

/** `refused`: the key does not allow it, or it is not there. `unavailable`: no usable answer. */
export class SourceHostError extends Error {
  constructor(
    readonly kind: "refused" | "unavailable",
    detail: string,
  ) {
    super(detail);
    this.name = "SourceHostError";
  }
}

export interface SourceHost {
  /** The newest commit of a branch or tag; `null` when there is no such name. */
  commit(repository: string, ref: string): Promise<SourceCommit | null>;
  defaultBranch(repository: string): Promise<string>;
  /** Commit ids of a branch, newest first. */
  history(repository: string, branch: string, count: number): Promise<readonly string[]>;
  /** How `head` stands to `base`: it is ahead when it holds everything `base` does and more. */
  isAhead(repository: string, base: string, head: string): Promise<boolean>;
  files(repository: string, tree: string): Promise<readonly SourceFile[]>;
  /** A file's content, base64. */
  readFile(repository: string, sha: string): Promise<string>;
  writeFile(repository: string, content: string): Promise<string>;
  writeTree(repository: string, base: string, entries: readonly SourceTreeEntry[]): Promise<string>;
  writeCommit(repository: string, message: string, tree: string, parent: string): Promise<string>;
  createBranch(repository: string, branch: string, commit: string): Promise<void>;
  deleteBranch(repository: string, branch: string): Promise<void>;
  openChange(repository: string, options: { readonly branch: string; readonly into: string; readonly title: string; readonly body: string }): Promise<SourceChange>;
  closeChange(repository: string, number: number): Promise<void>;
  checks(repository: string, commit: string): Promise<readonly SourceCheck[]>;
  /** Merges only if the change still holds exactly `head`. */
  merge(repository: string, number: number, head: string): Promise<boolean>;
}

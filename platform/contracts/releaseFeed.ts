/** One published release, as the Admin update notice needs it. */
export interface ReleaseInfo {
  /** The version without a leading "v" (for example "1.4.0"). */
  readonly version: string;
  readonly name: string;
  /** Release notes as Markdown text. Untrusted: the browser must render them without raw HTML. */
  readonly notes: string;
  /** An `https` address of the release page. */
  readonly url: string;
  /** When it was published, as UTC milliseconds. */
  readonly publishedAtUtcMs: number;
}

/**
 * Where the newest release comes from (ADR 0004, decision 7). The only outbound call the app's server makes.
 * `"none"` means no release is published yet. `null` means "could not tell" (no network, a refusal, a bad
 * answer) and is never an error for the caller.
 */
export interface ReleaseFeed {
  latest(): Promise<ReleaseInfo | "none" | null>;
}

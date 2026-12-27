import { z } from "zod";
import type { ReleaseFeed, ReleaseInfo } from "../../contracts";
import { parseSemver } from "../../../core/updates/semver";

export interface GitHubReleaseFeedOptions {
  /** "owner/name" of the repository to read. */
  readonly repository: string;
  readonly timeoutMs: number;
  /** Longest release notes kept, in characters. */
  readonly maxNotesLength: number;
  /** Why a check failed, for the server log. Never shown. */
  readonly onFailure?: (detail: string) => void;
  /** Replaceable for tests. */
  readonly fetch?: typeof fetch;
}

const answerSchema = z.object({
  tag_name: z.string().max(100),
  name: z.string().max(300).nullable().optional(),
  body: z.string().max(1_000_000).nullable().optional(),
  html_url: z.string().max(2_000),
  published_at: z.string().max(40).nullable().optional(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
});

const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

/** The release in GitHub's answer, or `null` when the answer is not a published, full release with an `https` page. */
function releaseFromAnswer(answer: unknown, maxNotesLength: number): ReleaseInfo | null {
  const parsed = answerSchema.safeParse(answer);
  if (!parsed.success || parsed.data.draft === true || parsed.data.prerelease === true) return null;
  const { tag_name: tag, name, body, html_url: url, published_at: published } = parsed.data;
  const version = parseSemver(tag);
  if (version === null || version.pre.length > 0 || !isHttps(url)) return null;
  const title = (name ?? "").trim();
  const at = Date.parse(published ?? "");
  return {
    version: `${version.major}.${version.minor}.${version.patch}`,
    name: title === "" ? tag : title,
    notes: (body ?? "").slice(0, maxNotesLength),
    url,
    publishedAtUtcMs: Number.isFinite(at) ? at : 0,
  };
}

/**
 * Reads the latest published release from GitHub's public REST API (`GET /repos/{owner}/{repo}/releases/latest`,
 * documented to leave out drafts and pre-releases). A plain unauthenticated request: no token, no cookies, and nothing
 * that names the station. GitHub answers 404 while
 * a repository has no release: that gives `"none"`. Every failure gives `null`.
 */
export class GitHubReleaseFeed implements ReleaseFeed {
  constructor(private readonly options: GitHubReleaseFeedOptions) {}

  async latest(): Promise<ReleaseInfo | "none" | null> {
    const { repository, timeoutMs, maxNotesLength } = this.options;
    if (!REPOSITORY.test(repository)) return null;
    try {
      const response = await (this.options.fetch ?? fetch)(`https://api.github.com/repos/${repository}/releases/latest`, {
        method: "GET",
        headers: { accept: "application/vnd.github+json", "user-agent": "euno-update-check" },
        credentials: "omit",
        // Workers accepts only "follow" and "manual". A redirect is then an answer that is not 200: a failure.
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 404) return "none";
      if (response.status !== 200) {
        this.options.onFailure?.(`status ${response.status}`);
        return null;
      }
      return releaseFromAnswer(await response.json(), maxNotesLength);
    } catch (error) {
      this.options.onFailure?.(error instanceof Error ? error.message : "request failed");
      return null;
    }
  }
}

function isHttps(text: string): boolean {
  try {
    return new URL(text).protocol === "https:";
  } catch {
    return false;
  }
}

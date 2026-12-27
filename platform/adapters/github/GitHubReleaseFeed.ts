import type { ReleaseFeed, ReleaseInfo } from "../../contracts";
import { parseSemver } from "../../../core/updates/semver";
import { decodeEntities, markdownFromHtml } from "./releaseNotes";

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

const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
/** More of the feed than this is not read. */
const FEED_LIMIT = 1_000_000;

interface FeedEntry {
  readonly name: string;
  readonly notes: string;
  readonly publishedAtUtcMs: number;
}

/** The entry of GitHub's releases feed for one tag, or `null` when the feed (its newest ten) does not hold it. */
function entryFor(feed: string, path: string): FeedEntry | null {
  for (const [entry] of feed.matchAll(/<entry>[\s\S]*?<\/entry>/g)) {
    const link = /<link\s[^<>]*href="([^"<>]*)"/.exec(entry)?.[1];
    if (link === undefined || !decodeEntities(link).endsWith(path)) continue;
    const at = Date.parse(/<updated>([^<]*)<\/updated>/.exec(entry)?.[1] ?? "");
    return {
      name: decodeEntities(/<title>([^<]*)<\/title>/.exec(entry)?.[1] ?? "").trim(),
      notes: markdownFromHtml(decodeEntities(/<content[^<>]*>([^<]*)<\/content>/.exec(entry)?.[1] ?? "")),
      publishedAtUtcMs: Number.isFinite(at) ? at : 0,
    };
  }
  return null;
}

/**
 * Reads the latest published release from GitHub's web pages: `/releases/latest` redirects to the newest full release
 * ([GitHub's docs](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)), and
 * `/releases.atom` holds its title and notes. Not the REST API: without a key it allows 60 calls an hour per address,
 * which hosts share, and from Cloudflare it answered "rate limit exceeded" (seen 2026-12-27). No token, no cookies and
 * nothing that names the station. Every failure gives `null`.
 */
export class GitHubReleaseFeed implements ReleaseFeed {
  constructor(private readonly options: GitHubReleaseFeedOptions) {}

  private get(path: string): Promise<Response> {
    return (this.options.fetch ?? fetch)(`https://github.com/${this.options.repository}${path}`, {
      method: "GET",
      headers: { "user-agent": "euno-update-check" },
      credentials: "omit",
      // Workers accepts only "follow" and "manual". The redirect is the answer that is wanted here.
      redirect: "manual",
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
  }

  private failed(detail: string): null {
    this.options.onFailure?.(detail);
    return null;
  }

  /** The newest release's tag as it stands in its address, `"none"` when there is none, or `null` on a failure. */
  private async newestTag(): Promise<string | null> {
    const latest = await this.get("/releases/latest");
    if (latest.status === 404) return "none";
    if (latest.status !== 302 && latest.status !== 301) return this.failed(`status ${latest.status}`);
    const location = latest.headers.get("location") ?? "";
    // With no release it points back at the list.
    if (location.endsWith("/releases")) return "none";
    return /\/releases\/tag\/([^/?#]+)$/.exec(location)?.[1] ?? this.failed("an unexpected redirect");
  }

  private async read(tag: string): Promise<ReleaseInfo | null> {
    const version = parseSemver(decodeURIComponent(tag));
    if (version === null || version.pre.length > 0) return this.failed("not a release version");
    const feed = await this.get("/releases.atom");
    if (feed.status !== 200) return this.failed(`feed status ${feed.status}`);
    const path = `/releases/tag/${tag}`;
    const entry = entryFor((await feed.text()).slice(0, FEED_LIMIT), path);
    return {
      version: `${version.major}.${version.minor}.${version.patch}`,
      name: entry?.name || decodeURIComponent(tag),
      notes: (entry?.notes ?? "").slice(0, this.options.maxNotesLength),
      url: `https://github.com/${this.options.repository}${path}`,
      publishedAtUtcMs: entry?.publishedAtUtcMs ?? 0,
    };
  }

  async latest(): Promise<ReleaseInfo | "none" | null> {
    if (!REPOSITORY.test(this.options.repository)) return null;
    try {
      const tag = await this.newestTag();
      // "none" is never a release's address: a tag is a version, and anything else is refused.
      return tag === null || tag === "none" ? tag : await this.read(tag);
    } catch (error) {
      return this.failed(error instanceof Error ? error.message : "request failed");
    }
  }
}

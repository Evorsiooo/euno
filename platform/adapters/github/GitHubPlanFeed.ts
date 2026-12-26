import type { PlanFeed } from "../../contracts";

export interface GitHubPlanFeedOptions {
  /** "owner/name" of the repository to read. */
  readonly repository: string;
  /** The file's path in the repository. */
  readonly path: string;
  readonly timeoutMs: number;
  /** Replaceable for tests. */
  readonly fetch?: typeof fetch;
}

const REPOSITORY = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
/** A list of plans is a few kilobytes; anything far larger is not one. */
const MAX_CHARACTERS = 100_000;

/**
 * Reads one JSON file from the `main` branch of a public GitHub repository. A plain unauthenticated request: no
 * token, no cookies, and nothing that names the station. Every failure gives `null`.
 */
export class GitHubPlanFeed implements PlanFeed {
  constructor(private readonly options: GitHubPlanFeedOptions) {}

  async latest(): Promise<unknown> {
    const { repository, path, timeoutMs } = this.options;
    if (!REPOSITORY.test(repository)) return null;
    try {
      const response = await (this.options.fetch ?? fetch)(`https://raw.githubusercontent.com/${repository}/main/${path}`, {
        method: "GET",
        headers: { "user-agent": "euno-update-check" },
        credentials: "omit",
        // Workers accepts only "follow" and "manual". A redirect is then an answer that is not 200: a failure.
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200) return null;
      const text = await response.text();
      return text.length > MAX_CHARACTERS ? null : (JSON.parse(text) as unknown);
    } catch {
      return null;
    }
  }
}

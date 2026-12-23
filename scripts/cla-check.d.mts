export declare const SENTENCE: string;
export declare const CONTEXT: string;
export declare const BRANCH: string;
export type Api = (method: string, path: string, body?: unknown) => Promise<unknown>;
export declare function githubApi(token: string, repository: string, fetchImpl?: typeof fetch): Api;
export declare function pullNumbers(api: Api, event: unknown): Promise<number[]>;
export declare function checkPullRequest(input: {
  api: Api;
  repository: string;
  number: number;
  now?: () => Date;
}): Promise<{ state: "success" | "failure" | "skipped"; missing: string[] }>;

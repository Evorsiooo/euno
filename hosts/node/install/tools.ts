/** The outside things a server install does: fetch a release, and run npm. */
import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { promisify } from "node:util";

const execute = promisify(execFile);

export interface Tools {
  /** Unpacks one release of a public repository into `into`. No account or key. `false` when there is no such release. */
  readonly release: (repository: string, version: string, into: string) => Promise<boolean>;
  /** Runs `npm` in a folder. Throws when it fails. */
  readonly npm: (folder: string, args: readonly string[]) => Promise<void>;
}

/** Ten minutes: a small server can be slow to install and build. */
const STEP_TIMEOUT_MS = 600_000;
/** What a build may say before it is cut off. */
const OUTPUT_BYTES = 8 * 1024 * 1024;

/** The server's secrets are not handed to package scripts or the build. */
function cleanEnvironment(): NodeJS.ProcessEnv {
  const keep = ["PATH", "HOME", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS", "npm_config_cache", "npm_config_registry"];
  return Object.fromEntries(keep.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])));
}

export const serverTools: Tools = {
  async release(repository, version, into) {
    // https://docs.github.com/en/rest/repos/contents#download-a-repository-archive-tar (read 2026-12-26)
    const response = await fetch(`https://api.github.com/repos/${repository}/tarball/v${encodeURIComponent(version)}`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "euno-install" },
      signal: AbortSignal.timeout(STEP_TIMEOUT_MS),
    });
    if (response.status === 404) return false;
    if (!response.ok || response.body === null) throw new Error(`the download answered ${response.status}`);
    await mkdir(into, { recursive: true });
    const archive = `${into}.tar.gz`;
    await pipeline(Readable.fromWeb(response.body as ReadableStream), createWriteStream(archive));
    await execute("tar", ["-xzf", archive, "-C", into, "--strip-components=1"], { timeout: STEP_TIMEOUT_MS });
    await rm(archive, { force: true });
    return true;
  },
  async npm(folder, args) {
    try {
      await execute("npm", [...args], { cwd: folder, env: cleanEnvironment(), timeout: STEP_TIMEOUT_MS, maxBuffer: OUTPUT_BYTES });
    } catch (error) {
      // The end of the output names what failed; it goes to the server log only.
      const output = error as { stdout?: string; stderr?: string };
      console.error(`euno: npm ${args.join(" ")} failed:\n${`${output.stdout ?? ""}\n${output.stderr ?? ""}`.slice(-4_000)}`);
      throw new Error(`npm ${args[0]} failed`);
    }
  },
};

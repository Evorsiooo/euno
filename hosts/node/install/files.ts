/** Reading and copying a server's own source folder. */
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { FileMap } from "../../../core/install/plan";

/** Not source: what is installed, built, stored or private, at the top of the folder. */
const LEFT_OUT = new Set(["node_modules", "dist", "data", ".git", ".install", ".wrangler", "coverage", "reports", "test-results", "playwright-report", ".env", ".dev.vars"]);

const source = (relative: string): boolean => {
  const top = relative.split("/")[0] ?? "";
  return !LEFT_OUT.has(top) && !top.startsWith(".env.") && !top.startsWith(".dev.vars.");
};

/** Every source file, `/` between parts, with a fingerprint of its content. */
export async function fingerprints(root: string): Promise<FileMap> {
  const found = new Map<string, string>();
  const walk = async (folder: string): Promise<void> => {
    for (const entry of await readdir(path.join(root, folder), { withFileTypes: true })) {
      const relative = folder === "" ? entry.name : `${folder}/${entry.name}`;
      if (!source(relative)) continue;
      if (entry.isDirectory()) await walk(relative);
      else if (entry.isFile()) found.set(relative, createHash("sha256").update(await readFile(path.join(root, relative))).digest("hex"));
    }
  };
  await walk("");
  return found;
}

/** A copy of the source folder to build in. */
export async function copySource(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  // One top entry at a time: the copy lives inside the folder it is made from, which `cp` refuses as a whole.
  for (const name of await readdir(from)) {
    if (source(name)) await cp(path.join(from, name), path.join(to, name), { recursive: true, verbatimSymlinks: true });
  }
}

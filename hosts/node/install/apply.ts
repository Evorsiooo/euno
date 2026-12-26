/**
 * Puts a checked build in place of the running one, keeping everything it replaces so that `scripts/rollback.mjs`
 * can put it back. The record is written first: a failure is undone at once, and a stop half way through at the next
 * start. A way back that has not been used up is never written over.
 */
import { existsSync } from "node:fs";
import { copyFile, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pending, restore } from "../../../scripts/rollback.mjs";

export interface Changes {
  readonly write: readonly string[];
  readonly remove: readonly string[];
}

export async function applyBuild(root: string, stage: string, changes: Changes): Promise<void> {
  if (pending(root)) throw new Error("an install is still waiting to be confirmed");
  const rollback = path.join(root, ".install", "rollback");
  await rm(rollback, { recursive: true, force: true });
  await mkdir(path.join(rollback, "files"), { recursive: true });
  const saved = [...changes.write, ...changes.remove].filter((file) => existsSync(path.join(root, file)));
  const added = changes.write.filter((file) => !existsSync(path.join(root, file)));
  for (const file of saved) {
    await mkdir(path.dirname(path.join(rollback, "files", file)), { recursive: true });
    await copyFile(path.join(root, file), path.join(rollback, "files", file));
  }
  // Written beside and renamed, so the record is either whole or not there.
  await writeFile(path.join(rollback, "record.tmp"), JSON.stringify({ added, saved }));
  await rename(path.join(rollback, "record.tmp"), path.join(rollback, "record.json"));
  try {
    await swap(root, stage, rollback, changes);
  } catch (error) {
    restore(root);
    throw error;
  }
}

async function swap(root: string, stage: string, rollback: string, changes: Changes): Promise<void> {
  for (const file of changes.write) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await copyFile(path.join(stage, file), path.join(root, file));
  }
  for (const file of changes.remove) await rm(path.join(root, file), { force: true });
  for (const folder of ["dist", "node_modules"]) {
    if (existsSync(path.join(root, folder))) await rename(path.join(root, folder), path.join(rollback, folder));
    await rename(path.join(stage, folder), path.join(root, folder));
  }
}

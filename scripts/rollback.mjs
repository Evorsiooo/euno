/**
 * Puts a server's folder back as it was before an install. Plain Node with nothing installed: it must work when the
 * new packages or the new build are what broke. `hosts/node/install/apply.ts` writes what it reads.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export const INSTALL_DIR = ".install";

export const paths = (root) => ({
  stage: path.join(root, INSTALL_DIR, "stage"),
  rollback: path.join(root, INSTALL_DIR, "rollback"),
  record: path.join(root, INSTALL_DIR, "rollback", "record.json"),
  rolledBack: path.join(root, INSTALL_DIR, "rolled-back"),
});

/** True when an install has been put in place and not yet seen to start. */
export const pending = (root) => existsSync(paths(root).record);

export function restore(root) {
  const at = paths(root);
  let record;
  try {
    record = JSON.parse(readFileSync(at.record, "utf8"));
  } catch {
    // The record is written whole before anything is replaced: one that cannot be read means nothing was.
    console.error("euno: the record of the last install cannot be read; keeping the files as they are");
    rmSync(at.record, { force: true });
    return;
  }
  const { added, saved } = record;
  for (const file of added) rmSync(path.join(root, file), { force: true });
  for (const file of saved) {
    const kept = path.join(at.rollback, "files", file);
    if (!existsSync(kept)) continue;
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    renameSync(kept, path.join(root, file));
  }
  for (const folder of ["dist", "node_modules"]) {
    const kept = path.join(at.rollback, folder);
    if (!existsSync(kept)) continue;
    rmSync(path.join(root, folder), { recursive: true, force: true });
    renameSync(kept, path.join(root, folder));
  }
  rmSync(at.rollback, { recursive: true, force: true });
  writeFileSync(at.rolledBack, new Date().toISOString());
}

/** The install started well: the way back is no longer needed. */
export function confirm(root) {
  // The record goes first: a stop during the long delete must not leave a half-empty way back to be used.
  rmSync(paths(root).record, { force: true });
  rmSync(paths(root).rollback, { recursive: true, force: true });
}

import type { ModuleFile } from "../../../../core/install/moduleFiles";

export interface Folder {
  readonly name: string;
  readonly files: readonly ModuleFile[];
}

/** Files a computer adds on its own, and installed packages, are no part of a module. */
const skipped = (path: string): boolean => path.split("/").some((part) => part.startsWith(".") || part === "node_modules" || part === "Thumbs.db");

/** Built in pieces: one call cannot take a large array. */
function base64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8_192) text += String.fromCharCode(...bytes.subarray(at, at + 8_192));
  return btoa(text);
}

/** A chosen folder: its name, and its files with paths inside it. `null` when nothing usable was chosen. */
export async function readFolder(chosen: readonly File[]): Promise<Folder | null> {
  const name = chosen[0]?.webkitRelativePath.split("/")[0] ?? "";
  const kept = chosen.map((file) => ({ file, path: file.webkitRelativePath.slice(name.length + 1) })).filter(({ path }) => path !== "" && !skipped(path));
  if (name === "" || kept.length === 0) return null;
  const files = await Promise.all(kept.map(async ({ file, path }) => ({ path, content: base64(new Uint8Array(await file.arrayBuffer())) })));
  return { name, files };
}

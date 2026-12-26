/** Checks on the files of a module somebody uploads, before any of them is written anywhere. */

export interface ModuleFile {
  /** Inside the module's folder, with `/` between parts. */
  readonly path: string;
  /** Base64. */
  readonly content: string;
}

export interface ModuleLimits {
  readonly maxFiles: number;
  readonly maxBytes: number;
}

export interface CheckedModule {
  /** The folder name, which is the module's id. */
  readonly id: string;
  /** From `manifest.ts`; `null` when it cannot be read there. */
  readonly version: string | null;
  readonly files: readonly ModuleFile[];
}

export type ModuleProblem = "name" | "files" | "size" | "manifest";

const ID = /^[a-z][a-z0-9-]{0,39}$/;
/** No part may start with a dot, so `..` and hidden files are both refused. */
const PART = /^[A-Za-z0-9_][A-Za-z0-9_. -]{0,99}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const bytesOf = (content: string): number => Math.floor((content.length * 3) / 4) - (content.endsWith("==") ? 2 : content.endsWith("=") ? 1 : 0);

const safePath = (path: string): boolean => path.length <= 300 && path.split("/").every((part) => PART.test(part));

/** Safe, different names, content that is what it says it is, and not too many. */
function usable(files: readonly ModuleFile[], most: number): boolean {
  if (files.length === 0 || files.length > most) return false;
  if (new Set(files.map((file) => file.path.toLowerCase())).size !== files.length) return false;
  return files.every((file) => safePath(file.path) && BASE64.test(file.content) && file.content.length % 4 === 0);
}

/** `textOf` reads one file's base64 as text. */
export function checkModuleFiles(folder: string, files: readonly ModuleFile[], limits: ModuleLimits, textOf: (content: string) => string): CheckedModule | ModuleProblem {
  if (!ID.test(folder)) return "name";
  if (!usable(files, limits.maxFiles)) return "files";
  if (files.reduce((sum, file) => sum + bytesOf(file.content), 0) > limits.maxBytes) return "size";
  const manifest = files.find((file) => file.path === "manifest.ts");
  if (manifest === undefined) return "manifest";
  const text = textOf(manifest.content);
  const id = /\bid:\s*["']([^"']+)["']/.exec(text)?.[1];
  if (id !== undefined && id !== folder) return "name";
  return { id: folder, version: /\bversion:\s*["']([^"']{1,40})["']/.exec(text)?.[1] ?? null, files };
}

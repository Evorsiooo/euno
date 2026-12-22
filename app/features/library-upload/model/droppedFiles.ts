/** Files and folders dropped on the screen, as the browser's file system entries give them. */
export interface DroppedEntry {
  readonly name: string;
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  file?(found: (file: File) => void, failed: (error: unknown) => void): void;
  createReader?(): { readEntries(found: (entries: DroppedEntry[]) => void, failed: (error: unknown) => void): void };
}

/** From a folder only these are taken; a file dropped by itself is taken whatever it is, so a wrong one is reported. */
const IN_FOLDERS = /\.(mp3|m4a|wav|flac|ogg|opus|webm|m3u8?|pls)$/i;

const fileOf = (entry: DroppedEntry): Promise<File | null> => new Promise((resolve) => (entry.file === undefined ? resolve(null) : entry.file(resolve, () => resolve(null))));

/** A folder is listed a part at a time, until a part comes back empty. A folder that cannot be read gives what it gave. */
async function childrenOf(entry: DroppedEntry): Promise<DroppedEntry[]> {
  const reader = entry.createReader?.();
  const all: DroppedEntry[] = [];
  if (reader === undefined) return all;
  for (;;) {
    const part = await new Promise<DroppedEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])));
    if (part.length === 0) return all.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    all.push(...part);
  }
}

async function walk(entry: DroppedEntry, inFolder: boolean, into: File[]): Promise<void> {
  if (entry.isDirectory) {
    for (const child of await childrenOf(entry)) await walk(child, true, into);
  } else if (!inFolder || IN_FOLDERS.test(entry.name)) {
    const file = await fileOf(entry);
    if (file !== null) into.push(file);
  }
}

export async function filesOfEntries(entries: readonly DroppedEntry[]): Promise<File[]> {
  const files: File[] = [];
  for (const entry of entries) await walk(entry, false, files);
  return files;
}

/**
 * Every file of a drop, folders included. The entries must be taken from the event before anything is awaited: the browser
 * empties the list after the handler. Entries are walked only when a folder is among them; otherwise the plain file list is
 * used (WebKit can give an entry that cannot be read for a file it lists fine).
 */
export function droppedFiles(data: Pick<DataTransfer, "items" | "files">): Promise<File[]> {
  const entries = [...data.items].map((item) => item.webkitGetAsEntry?.() as DroppedEntry | null | undefined);
  const plain = [...data.files];
  const given = entries.filter((entry) => entry != null);
  return given.length === entries.length && given.some((entry) => entry.isDirectory) ? filesOfEntries(given) : Promise.resolve(plain);
}

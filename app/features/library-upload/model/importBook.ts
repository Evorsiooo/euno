import { matchEntries, parsePlaylistFile, type AddedFile } from "../../../../core";
import { addLater, importPlaylist, readPlaylistText, reportLines, type ImportLimits, type ImportSend } from "./playlistImport";
import type { FileRow } from "./types";

export interface ImportBookDeps {
  readonly rows: () => readonly FileRow[];
  /** The track a finished file became, or null. */
  readonly trackIdOf: (rowId: string) => string | null;
  readonly limits: () => ImportLimits;
  readonly send: ImportSend;
  /** One short report, a few lines. */
  readonly report: (lines: readonly string[]) => void;
  /** Whether a playlist is being brought in right now. */
  readonly working: (on: boolean) => void;
}

interface Waiting {
  readonly file: File;
  readonly ids: readonly string[];
  /** File names, taken when the files were added, so a Clear of finished rows cannot lose a match. */
  readonly names: ReadonlyMap<string, string>;
  /** Rows whose tracks a run has already used. */
  readonly used: Set<string>;
  made: { readonly id: string; readonly name: string } | null;
  text: string | null;
  running: boolean;
  ran: boolean;
}

/**
 * The playlist files waiting for their audio (ux-spec 5.2). Each one runs when every file added with it has ended. A file
 * that failed and is retried later is added to the playlist then; until the rows are cleared, the book remembers it.
 */
export class ImportBook {
  private waiting: Waiting[] = [];
  private busy = 0;

  constructor(private readonly deps: ImportBookDeps) {}

  add(lists: readonly File[], ids: readonly string[], fileNames: readonly string[]): void {
    const names = new Map(ids.map((id, index) => [id, fileNames[index] ?? ""]));
    for (const file of lists) this.waiting.push({ file, ids, names, used: new Set(), made: null, text: null, running: false, ran: false });
    this.check();
  }

  /** Call whenever the rows change. */
  check(): void {
    const status = new Map(this.deps.rows().map((row) => [row.id, row.status]));
    const ended = (id: string) => ["done", "failed", undefined].includes(status.get(id));
    for (const entry of this.waiting) {
      if (entry.running || !entry.ids.every(ended)) continue;
      const fresh = entry.ids.filter((id) => !entry.used.has(id) && this.deps.trackIdOf(id) !== null);
      if (!entry.ran || fresh.length > 0) void this.run(entry, fresh);
    }
    // Nothing more can happen once no file is left that could be retried.
    this.waiting = this.waiting.filter((entry) => entry.running || !entry.ran || entry.ids.some((id) => status.get(id) === "failed" || (status.has(id) && status.get(id) !== "done")));
  }

  private async run(entry: Waiting, fresh: readonly string[]): Promise<void> {
    entry.running = true;
    entry.ran = true;
    this.busy += 1;
    this.deps.working(true);
    const added: AddedFile[] = fresh.map((id) => ({ fileName: entry.names.get(id) ?? "", trackId: this.deps.trackIdOf(id) ?? "" }));
    for (const id of fresh) entry.used.add(id);
    try {
      const lines = entry.made === null ? await this.first(entry, added) : await this.more(entry, entry.made, added);
      if (lines !== null) this.deps.report(lines);
    } finally {
      entry.running = false;
      this.busy -= 1;
      this.deps.working(this.busy > 0);
      this.check();
    }
  }

  private async first(entry: Waiting, added: readonly AddedFile[]): Promise<readonly string[]> {
    const limits = this.deps.limits();
    entry.text ??= await readPlaylistText(entry.file, limits.maxFileBytes);
    if (entry.text === null) return [`Could not read "${entry.file.name}". It may be too big.`];
    const unavailable = entry.ids.filter((id) => this.deps.trackIdOf(id) === null).map((id) => entry.names.get(id) ?? "");
    const report = await importPlaylist({ fileName: entry.file.name, text: entry.text, added, unavailable, limits, send: this.deps.send });
    if (report.playlistId !== undefined) entry.made = { id: report.playlistId, name: report.playlistName };
    return reportLines(report);
  }

  private async more(entry: Waiting, made: { readonly id: string; readonly name: string }, added: readonly AddedFile[]): Promise<readonly string[] | null> {
    const limits = this.deps.limits();
    const { trackIds } = matchEntries(parsePlaylistFile(entry.text ?? "", limits.maxEntries).entries, added);
    if (trackIds.length === 0) return null;
    return addLater({ playlistName: made.name, playlistId: made.id, trackIds, limits, send: this.deps.send });
  }
}

/**
 * What a module's SQL may touch (ADR 0005, decision 4). SQLite cannot run text built inside a statement, so a table
 * can only be reached by naming it: every name is checked, and every write must name a table of the module's own.
 * No imports: `scripts/check-modules.mjs` runs this same file at build.
 */

/** The station's tables a module with `library.read` may read. It can never write them. */
export const SHARED_TABLES: ReadonlySet<string> = new Set(["tracks", "playlists", "playlist_tracks", "replays", "play_history"]);

export interface SqlRules {
  /** The module id with `_` for `-`, then `_`. Everything the module creates or writes starts with it. */
  readonly prefix: string;
  /** Every table that is not this module's: the station's and the other modules'. */
  readonly protected: ReadonlySet<string>;
  readonly mayReadShared: boolean;
  /** Migrations may also create, alter and drop the module's own tables and indexes. */
  readonly migration?: boolean;
}

const TOKEN = /\s+|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*'|"(?:[^"]|"")*"|`(?:[^`]|``)*`|\[[^\]]*\]|\d+|[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*|[\s\S]/g;
/**
 * A quote left open, or a character this reader and SQLite could disagree about. `$ @ : #` start SQLite's named
 * parameters, which may hold a quote of their own (`$a(')`), so modules bind with `?` only.
 */
const STRAY = new Set(["'", '"', "`", "[", "\0", "$", "@", ":", "#"]);
const HIDDEN = /^(sqlite_|pragma_|_cf_|d1_)/;

interface Token {
  /** Lower case, quotes taken off: what SQLite would take it to name. */
  readonly name: string;
  /** A bare word, so it can be a keyword. */
  readonly word: string | null;
}

function tokens(sql: string): Token[] | null {
  const out: Token[] = [];
  for (const [text] of sql.matchAll(TOKEN)) {
    if (/^(\s|--|\/\*)/.test(text)) continue;
    if (STRAY.has(text)) return null;
    const quoted = /^['"`[]/.test(text);
    const name = (quoted ? text.slice(1, -1) : text).toLowerCase();
    out.push({ name, word: !quoted && /^[a-z_]/.test(name) ? name : null });
  }
  return out;
}

const STARTS = new Set(["select", "insert", "update", "delete", "with", "replace"]);

function startsWell(all: readonly Token[], migration: boolean): boolean {
  if (STARTS.has(all[0]?.word ?? "")) return true;
  return migration && changesSchema(all);
}

function changesSchema(all: readonly Token[]): boolean {
  const first = all[0]?.word;
  const what = all[1]?.word === "unique" ? all[2]?.word : all[1]?.word;
  if (first === "alter") return what === "table";
  return (first === "create" || first === "drop") && (what === "table" || what === "index");
}

type Words = (at: number) => string | null;

/** After `TABLE` or `INDEX`, past any `IF NOT EXISTS`. */
function pastExists(word: Words, at: number): number {
  while (word(at) === "if" || word(at) === "not" || word(at) === "exists") at++;
  return at;
}

/** Where the name written to stands, when the word at `i` announces one. */
function written(word: Words, i: number): number | null {
  const w = word(i);
  if (w === "into" || w === "references") return i + 1;
  if (w === "rename" && word(i + 1) === "to") return i + 2;
  if (w === "delete" && word(i + 1) === "from") return i + 2;
  // `DO UPDATE SET` and `ON UPDATE CASCADE` name no table.
  if (w !== "update" || word(i - 1) === "do" || word(i - 1) === "on") return null;
  return word(i + 1) === "or" ? i + 3 : i + 1;
}

/** Where the name created, altered or dropped stands. */
function reshaped(word: Words, i: number): number | null {
  const first = word(0);
  if (first !== "create" && first !== "drop" && first !== "alter") return null;
  if (word(i) === "table" || word(i) === "index") return pastExists(word, i + 1);
  // `CREATE INDEX name ON table`.
  return first === "create" && word(i) === "on" && word(1) !== "table" ? i + 1 : null;
}

/** The positions of the names a statement writes to, creates or changes. */
function targets(all: readonly Token[]): number[] {
  const word: Words = (i) => all[i]?.word ?? null;
  return all.flatMap((_, i) => [written(word, i), reshaped(word, i)]).filter((at) => at !== null);
}

/** Why the statement is refused, or null when the module may run it. */
export function refusedSql(sql: string, rules: SqlRules): string | null {
  const all = tokens(sql);
  if (all === null) return "it cannot be read";
  if (all.at(-1)?.name === ";") all.pop();
  if (all.some((token) => token.name === ";")) return "one statement at a time";
  if (!startsWell(all, rules.migration === true)) return "this kind of statement is not allowed";
  const named = namedOutside(all, rules);
  if (named !== null) return named;
  const wrong = targets(all).find((at) => !own(all[at]?.name, rules));
  return wrong === undefined ? null : `it may only write its own tables, not ${all[wrong]?.name ?? "that"}`;
}

/** The first table named that the module may not even read. */
function namedOutside(all: readonly { readonly name: string }[], rules: SqlRules): string | null {
  for (const { name } of all) {
    if (HIDDEN.test(name)) return `it may not reach ${name}`;
    if (rules.protected.has(name) && !(rules.mayReadShared && SHARED_TABLES.has(name))) return `it may not reach the table ${name}`;
  }
  return null;
}

const own = (name: string | undefined, rules: SqlRules): boolean => name !== undefined && name.startsWith(rules.prefix) && !rules.protected.has(name);

/** The same for text that is only part of a statement, as the build check finds it in a module's files. */
export function refusedNames(sql: string, rules: SqlRules): string | null {
  return namedOutside(tokens(sql) ?? [], rules);
}

/** The tables some migration statements create. */
export function createdTables(sql: string): string[] {
  return [...sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?(\w+)/gi)].map((match) => (match[1] ?? "").toLowerCase());
}

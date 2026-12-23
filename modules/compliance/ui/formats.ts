/** Turns the plays of a period into the file the person downloads. Pure. */
import type { Play, Sender } from "./parse";

export type Period = { readonly fromMs: number; readonly toMs: number; readonly madeAtMs: number };

const COLUMNS = ["Played at (UTC)", "Artist", "Title", "Album", "Label", "ISRC", "Seconds", "Listeners", "DJ"] as const;

const cells = (play: Play): readonly (string | number)[] => [
  new Date(play.startedAtUtcMs).toISOString(),
  play.artist,
  play.title,
  play.album,
  play.label,
  play.isrc,
  Math.round(play.durationMs / 1_000),
  play.listeners ?? "",
  play.djName,
];

/** A spreadsheet runs a cell that starts like a formula, and tags come from anywhere. */
const harmless = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);

const csvCell = (value: string | number) => {
  const text = typeof value === "number" ? String(value) : harmless(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const tsvCell = (value: string | number) => (typeof value === "number" ? String(value) : harmless(value.replace(/[\t\r\n]+/g, " ")));

export const csvFile = (plays: readonly Play[]) => [COLUMNS, ...plays.map(cells)].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";

export const tsvFile = (plays: readonly Play[]) => [COLUMNS, ...plays.map(cells)].map((row) => row.map(tsvCell).join("\t")).join("\r\n") + "\r\n";

export const jsonFile = (plays: readonly Play[]) =>
  JSON.stringify(
    plays.map((play) => ({ ...play, startedAt: new Date(play.startedAtUtcMs).toISOString() })),
    null,
    2,
  );

/** Aggregate Tuning Hours for the whole period: every listener's hours added together. */
export const athFile = (hours: number | null, period: Period) =>
  `From (UTC),To (UTC),Aggregate Tuning Hours\r\n${new Date(period.fromMs).toISOString()},${new Date(Math.min(period.toMs, period.madeAtMs)).toISOString()},${hours === null ? "" : hours.toFixed(2)}\r\n`;

/** The file must be plain ASCII: accents are dropped, anything else becomes "?"; "^" and "|" mark the fields. */
function ascii(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\r\n\t^|]+/g, " ")
    .replace(/[^\x20-\x7e]/gu, "?");
}

const day = (ms: number) => {
  const date = new Date(ms);
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
};

/**
 * SoundExchange's "report of use" with its headers: 14 header rows, then one row per recording with how many times a
 * listener heard it. Layout from 37 CFR 370.4(e), read 2026-12-23.
 */
export function soundExchangeFile(plays: readonly Play[], sender: Sender, period: Period): string {
  const rows = new Map<string, { play: Play; performances: number }>();
  for (const play of plays) {
    const key = JSON.stringify([play.artist, play.title, play.isrc, play.album, play.label]);
    const row = rows.get(key) ?? { play, performances: 0 };
    row.performances += play.listeners ?? 0;
    rows.set(key, row);
  }
  const text = (value: string) => `^${ascii(value)}^`;
  const data = [...rows.values()].map(({ play, performances }) =>
    [text(sender.serviceName), text(sender.category), text(play.artist), text(play.title), text(play.isrc), text(play.album), text(play.label), performances].join("|"),
  );
  const header = [
    sender.serviceName,
    sender.contactName,
    sender.streetAddress,
    sender.cityStateZip,
    sender.phone,
    sender.email,
    day(period.fromMs),
    day(period.toMs - 1),
    day(period.madeAtMs),
    String(data.length),
    "^",
    "|",
    "",
  ].map(ascii);
  // The two rows naming the marks are the marks themselves.
  header[10] = "^";
  header[11] = "|";
  const columns = [
    "NAME_OF_SERVICE",
    "TRANSMISSION_CATEGORY",
    "FEATURED_ARTIST",
    "SOUND_RECORDING_TITLE",
    "ISRC",
    "ALBUM_TITLE",
    "MARKETING_LABEL",
    "ACTUAL_TOTAL_PERFORMANCES",
  ];
  return [...header, columns.join("|"), ...data].join("\r\n") + "\r\n";
}

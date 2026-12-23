/** The five things a webhook can hear about, and what each message says. */

export const EVENTS = ["track.changed", "show.started", "show.ended", "listener.milestone", "track.added"] as const;
export type WebhookEvent = (typeof EVENTS)[number];

export const EVENT_LABELS: Readonly<Record<WebhookEvent, string>> = {
  "track.changed": "A new song starts",
  "show.started": "A DJ goes live",
  "show.ended": "A live show ends",
  "listener.milestone": "Listeners reach a number",
  "track.added": "A song is added to the Library",
};

export type Kind = "discord" | "json";

export interface Happening {
  readonly event: WebhookEvent;
  readonly data: Readonly<Record<string, string | number>>;
}

/** Discord reads Markdown, so a song title must not become formatting, a link or a ping. */
const plain = (value: string | number): string => String(value).replace(/[\\*_~`|>[\]()#<-]/g, "\\$&");

const song = (data: Happening["data"]): string => {
  const title = plain(data.title ?? "");
  return data.artist === undefined || data.artist === "" ? `**${title}**` : `**${title}** by ${plain(data.artist)}`;
};

const SENTENCES: Readonly<Record<WebhookEvent, (data: Happening["data"], station: string) => string>> = {
  "track.changed": (data, station) => `Now playing on ${station}: ${song(data)}`,
  "show.started": (_, station) => `A DJ is live on ${station}.`,
  "show.ended": (_, station) => `The live show on ${station} has ended.`,
  "listener.milestone": (data, station) => `${plain(data.listeners ?? 0)} people are listening to ${station}.`,
  "track.added": (data, station) => `New in the ${station} library: ${song(data)}`,
};

/** The body sent to one address. Discord's limit is 2000 characters, and nobody is ever pinged. A test says so. */
export function messageFor(kind: Kind, happening: Happening, about: { readonly id: string; readonly station: string; readonly atUtcMs: number; readonly test?: boolean }): string {
  if (kind === "discord") {
    const sentence = SENTENCES[happening.event](happening.data, plain(about.station));
    return JSON.stringify({ content: (about.test ? `Test message, nothing happened. It would read: ${sentence}` : sentence).slice(0, 2_000), allowed_mentions: { parse: [] } });
  }
  return JSON.stringify({ id: about.id, event: happening.event, station: about.station, at: new Date(about.atUtcMs).toISOString(), data: happening.data, ...(about.test ? { test: true } : {}) });
}

/** The milestone numbers of the admin's list, smallest first. */
export const milestonesOf = (list: string): readonly number[] =>
  [...new Set(list.split(/[,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);

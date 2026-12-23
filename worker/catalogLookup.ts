/**
 * Looks a new track up in MusicBrainz, the public music catalog, to fill in a missing album (ADR 0002 decision 2). Off
 * until an admin turns it on and gives a contact address, which MusicBrainz requires of every program that asks
 * (https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting, checked 2026-12-22). Its use is free for non-commercial
 * stations only. The server asks, because a browser cannot name the program in its request.
 */
import { pickAlbum } from "../core";

const SEARCH = "https://musicbrainz.org/ws/2/recording";

export interface LookupSettings {
  readonly catalogLookup: boolean;
  readonly catalogContact: string;
  readonly catalogMinScore: number;
  readonly catalogTimeoutSeconds: number;
}

export interface LookupDeps {
  readonly settings: () => Promise<LookupSettings>;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly log: (detail: string) => void;
}

/** A quoted phrase in the catalog's search language. */
const phrase = (text: string): string => `"${text.replace(/[\\"]/g, "\\$&")}"`;

/** The album of a matching recording, or null: off, nothing sure enough, or the catalog did not answer. */
export async function lookUpAlbum(deps: LookupDeps, title: string, artist: string): Promise<string | null> {
  const settings = await deps.settings();
  // A request header holds plain characters only.
  const contact = settings.catalogContact.replace(/[^\x20-\x7e]|[()]/g, "").trim();
  if (!settings.catalogLookup || contact === "") return null;
  const query = new URLSearchParams({ query: `recording:${phrase(title)} AND artist:${phrase(artist)}`, fmt: "json", limit: "5" });
  try {
    const response = await deps.fetch(`${SEARCH}?${query.toString()}`, {
      headers: { accept: "application/json", "user-agent": `Euno/1.0 ( ${contact} )` },
      signal: AbortSignal.timeout(settings.catalogTimeoutSeconds * 1_000),
    });
    // 503 is how it says "too often" or "too busy": the file simply keeps its own tags.
    return response.ok ? pickAlbum(await response.json(), { title, artist, minScore: settings.catalogMinScore }) : null;
  } catch (error) {
    deps.log(`library: catalog lookup failed: ${error instanceof Error ? error.message : "unknown_error"}`);
    return null;
  }
}

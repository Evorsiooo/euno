import { defineGroup, int, rate, text } from "../../../platform/settings/fields";

/** The sound recording performance complement, 17 U.S.C. 114(j)(13), read 2026-12-23 (govinfo.gov, 2024 edition). */
export const US_LIMITS = { limitWindowMinutes: 180, maxSongsPerAlbum: 3, maxAlbumSongsBackToBack: 2, maxSongsPerArtist: 4, maxArtistSongsBackToBack: 3 };

export const complianceSettings = defineGroup("module-compliance", "admin", {
  /** The stretch of time the two "most plays" limits count over. */
  limitWindowMinutes: int(180, 1, 1_440),
  /** 0 switches a limit off. All start off: a station picks the rules that apply to it. */
  maxSongsPerAlbum: int(0, 0, 100),
  maxAlbumSongsBackToBack: int(0, 0, 100),
  maxSongsPerArtist: int(0, 0, 100),
  maxArtistSongsBackToBack: int(0, 0, 100),
  /** Who sends a report; the SoundExchange file opens with these. */
  serviceName: text("", 0, 200),
  contactName: text("", 0, 200),
  streetAddress: text("", 0, 200),
  cityStateZip: text("", 0, 200),
  phone: text("", 0, 50),
  email: text("", 0, 200),
  /** SoundExchange's transmission category (37 CFR 370.4(d)(2)(ii)); A is an ordinary webcast. */
  transmissionCategory: text("A", 1, 1),
  /** Longest period one report may cover, and how many plays the browser asks for at a time. */
  maxReportDays: int(92, 1, 400),
  reportPageSize: int(500, 20, 2_000),
  /** Two-letter country codes, separated by commas, where listeners are refused. Empty blocks nobody. */
  blockedCountryCodes: text("", 0, 1_000),
  /** Behind a proxy that names the visitor's country in a header, that header's name. Not needed on Cloudflare. */
  countryHeaderName: text("", 0, 100),
  /** Shown on the home page so rights holders know where to write. Empty shows nothing. */
  copyrightContact: text("", 0, 500),
  /** How many complaints the Listeners page lists, open ones first. */
  claimsListed: int(100, 10, 1_000),
  /** Seconds the copyright contact is shared between visitors. */
  contactCacheSeconds: int(300, 0, 3_600),
  read: rate(300, 60),
  write: rate(60, 60),
});

import { RATE_LIMIT_MIN_REQUESTS } from "./fields";
import { SETTINGS_GROUPS, type SettingsGroupKey, type SettingsOf } from "./groups";

/**
 * Ready-made choices for the setting groups, so an owner can pick a sentence instead of reading every number.
 * Each is the shipped values with a few changed. They are tuning choices, not measured facts; picking one fills the
 * form and nothing is saved until the owner says so. A group's first choice is always what the app ships with.
 */
export interface SettingsPreset {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  /** Every field of the group. */
  readonly values: object;
}

type Choice<K extends SettingsGroupKey> = readonly [id: string, name: string, about: string, changes: Partial<SettingsOf<K>>];
type Choices = { readonly [K in SettingsGroupKey]?: readonly Choice<K>[] };

type Rate = { readonly maxRequests: number; readonly windowSeconds: number };
const RATES: Readonly<Record<string, Rate>> = SETTINGS_GROUPS.rateLimits.defaults;

/** The limits whose scope starts with one of `areas`, with their count multiplied. */
const scaledRates = (areas: readonly string[], by: number): Partial<SettingsOf<"rateLimits">> =>
  Object.fromEntries(
    Object.entries(RATES)
      .filter(([scope]) => areas.some((area) => scope.startsWith(area)))
      .map(([scope, rate]) => [scope, { maxRequests: Math.max(RATE_LIMIT_MIN_REQUESTS, Math.round(rate.maxRequests * by)), windowSeconds: rate.windowSeconds }]),
  );

/** What the first choice, the shipped values, is for. */
const STANDARD: { readonly [K in SettingsGroupKey]?: string } = {
  voice: "Switches to a backup before free voice runs out, with up to four co-hosts.",
  rateLimits: "Room for normal use, and a stop to anyone hammering the station.",
  http: "Other websites cannot use your sign-in, and requests stay small.",
  studioLease: "A dropped DJ keeps the studio for half a minute.",
  playback: "Suits most connections.",
  driftServo: "Small drifts are smoothed by speed, large ones by a jump.",
  deviceTiers: "Turns quality down only after a few bad readings.",
  transitions: "Four-second blends with gentle tempo matching.",
  loudness: "Tracks are levelled to a common streaming volume.",
  voiceBed: "The DJ's voice is evened out moderately.",
  trackSelection: "Balances variety against tracks that follow well.",
  clocks: "Suits most connections.",
  server: "Changes show within about half a minute.",
  studioProtocol: "Listeners follow the studio a few seconds behind.",
  tabOwnership: "A short fade when playback moves to another tab.",
  security: "Strong password storage, no bot check.",
  accounts: "Passwords of at least ten characters.",
  storage: "Warns when storage is nine tenths full.",
  trash: "A deleted song can be put back for a month.",
  backups: "A backup a day without song audio, the last seven kept.",
  audit: "Keeps the log for about six months.",
  library: "Suits a normal connection.",
  playlists: "Room for a few hundred playlists.",
  rotation: "A track waits four hours, an artist one, an album two.",
  prepare: "Prepares two tracks at a time.",
  schedule: "The public schedule shows the week ahead.",
  autoDj: "Lines up about a quarter of an hour of music.",
  station: "Screens wait fifteen seconds for an answer.",
  player: "Never asks listeners whether they are still there.",
  listenerVoice: "Retries a lost voice connection within a minute.",
  embed: "Follows the visitor's light or dark setting.",
  images: "Pictures are kept small and clear enough.",
  updates: "Tells you when there is a new release.",
  studioDefaults: "Watches for silence and lowers the music under the voice.",
  history: "Keeps what was played for a year.",
  replays: "Saves live shows, with the DJ's voice.",
  screenTiming: "Meters and screens update smoothly.",
};

const CHOICES: Choices = {
  backups: [
    ["full", "Songs included", "A backup a day that copies song audio too.", { preset: "full" }],
    ["sparing", "Now and then", "One a week, the last four kept.", { everyHours: 168, keep: 4 }],
    ["gentle", "Small steps", "Less work per request, if a host cuts backups off.", { requestsPerStep: 12, rowsPerPiece: 50 }],
  ],
  trash: [
    ["long", "Keep longer", "A deleted song can be put back for three months.", { keepDays: 90 }],
    ["manual", "Only by hand", "Nothing in the trash is deleted unless you delete it.", { keepDays: 0, freeSpaceWhenFull: false }],
  ],
  voice: [
    ["saving", "Save voice minutes", "Shorter joins and one co-host, so less free voice time is counted.", { joinTtlSeconds: 300, sessionIdleSeconds: 3_600, maxCohosts: 1 }],
    ["alone", "Solo DJ", "No co-hosts.", { maxCohosts: 0 }],
  ],
  rateLimits: [
    ["guarded", "Guard sign-in", "Half as many sign-in and password tries are allowed.", scaledRates(["auth."], 0.5)],
    ["busy", "Busy team", "Staff pages and the studio may ask twice as often.", scaledRates(["admin.", "studio."], 2)],
  ],
  http: [["large", "Large requests", "For long lists or descriptions that are refused as too big.", { maxBodyBytes: 262_144 }]],
  studioLease: [
    ["quick", "Quick hand-over", "A dropped DJ loses the studio after 15 seconds, so another can start sooner.", { defaultTtlSeconds: 15 }],
    ["patient", "Patient", "A DJ on a poor connection has two minutes to come back.", { defaultTtlSeconds: 120 }],
  ],
  playback: [
    ["patchy", "Poor connections", "Loads tracks earlier, waits longer and tries more often.", { preloadLeadMs: 150_000, stallThresholdMs: 15_000, loadTimeoutMs: 30_000, maxReconnectAttempts: 12 }],
    ["quick", "Recover quickly", "Gives up on a stuck download sooner and reconnects faster.", { stallThresholdMs: 5_000, loadTimeoutMs: 10_000, reconnectMaxDelayMs: 15_000 }],
  ],
  driftServo: [
    ["tight", "Tight sync", "Keeps listeners closer together, correcting more often.", { deadbandMs: 25, hardSeekThresholdMs: 800 }],
    ["calm", "Fewer corrections", "Lets listeners drift further before changing anything.", { deadbandMs: 80, hardSeekThresholdMs: 3_000, standardRateMin: 0.985, standardRateMax: 1.015 }],
  ],
  deviceTiers: [
    ["weak", "Protect slow devices", "Lowers quality sooner and waits longer before raising it.", { stepDownSampleCount: 2, stepUpCooldownMs: 180_000 }],
    ["full", "Keep full quality longer", "Lowers quality only after many bad readings.", { stepDownSampleCount: 8, stepDownCooldownMs: 30_000 }],
  ],
  transitions: [
    ["long", "Long blends", "Eight-second crossfades.", { crossfadeMs: 8_000 }],
    ["short", "Short blends", "Two-second crossfades.", { crossfadeMs: 2_000 }],
    ["cuts", "No blending", "Tracks follow each other without a crossfade or tempo changes.", { crossfadeMs: 0, minTempoRatio: 1, maxTempoRatio: 1 }],
  ],
  loudness: [
    ["loud", "Louder", "A louder station, with less difference between quiet and loud.", { targetLufs: -11 }],
    ["quiet", "More headroom", "Quieter overall, keeping more of each track's dynamics.", { targetLufs: -18 }],
  ],
  voiceBed: [
    ["strong", "Very even voice", "Loud and quiet speech end up closer together.", { thresholdDb: -30, ratio: 6 }],
    ["gentle", "Natural voice", "Only the loudest speech is turned down.", { thresholdDb: -18, ratio: 2.5 }],
    ["off", "Off", "The microphone goes on air as it is.", { levellerEnabled: false }],
  ],
  trackSelection: [
    ["flow", "Smooth flow", "Strongly prefers tracks that match in tempo, energy and key.", { flowBase: 0.1 }],
    ["variety", "More surprise", "How well tracks follow each other counts for less.", { flowBase: 3 }],
  ],
  clocks: [["slow", "Slow networks", "Waits longer for the server's time.", { outputMaxRttMs: 10_000, serverMaxRttMs: 10_000, clientTimeoutMs: 15_000 }]],
  server: [
    ["fresh", "Changes show at once", "Keeps almost nothing in memory, so the database is read more.", { settingsCacheSeconds: 5, storageListCacheSeconds: 5, publicCacheMaxAgeSeconds: 0, publicCacheStaleSeconds: 0 }],
    ["thrifty", "Fewer database reads", "Keeps answers longer, so changes take a few minutes to show.", { settingsCacheSeconds: 300, storageListCacheSeconds: 300, publicCacheMaxAgeSeconds: 30, publicCacheStaleSeconds: 60 }],
  ],
  studioProtocol: [
    ["snappy", "Closer to the DJ", "Listeners hear changes sooner. Uses more requests.", { livePollSeconds: 3, queueDelaySeconds: 8, deskDelaySeconds: 6 }],
    ["thrifty", "Fewer requests", "Listeners hear changes later, and players ask less often.", { livePollSeconds: 10, idlePollSeconds: 300, queueDelaySeconds: 20, deskDelaySeconds: 15, deskSendEveryMs: 1_000 }],
  ],
  tabOwnership: [
    ["cut", "Cut at once", "No fade between tabs.", { handoffFadeMs: 0 }],
    ["slow", "Slow fade", "A fade of one and a half seconds.", { handoffFadeMs: 1_500 }],
  ],
  security: [
    ["bot", "Bot check", "Also checks for bots at sign-in and live voice. Needs the two bot check keys on the host.", { botCheck: true }],
    ["light", "Lighter sign-in", "Uses less processor time, but stored passwords are easier to guess if the database leaks.", { pbkdf2Iterations: 50_000 }],
  ],
  accounts: [["strict", "Longer passwords", "New passwords need at least fourteen characters.", { passwordMinLength: 14 }]],
  storage: [["early", "Warn early", "Warns when storage is three quarters full.", { warnAtPercent: 75 }]],
  audit: [
    ["month", "Keep a month", "Older entries are removed.", { retentionDays: 30 }],
    ["year", "Keep a year", "A longer record of who did what.", { retentionDays: 365 }],
  ],
  library: [["slow", "Slow upload line", "Sends fewer files at once and waits longer for each.", { maxFilesPerRequest: 2, requestsPerUpload: 1, uploadRequestSeconds: 180, uploadStallSeconds: 180 }]],
  playlists: [["big", "Big library", "Allows more and longer playlists.", { maxPlaylists: 1_000, maxTracksPerPlaylist: 20_000 }]],
  rotation: [
    ["varied", "Large library", "Waits much longer before repeating.", { trackSeparationMinutes: 720, artistSeparationMinutes: 120, albumSeparationMinutes: 240 }],
    ["small", "Small library", "Lets things repeat sooner, so few tracks are enough.", { trackSeparationMinutes: 60, artistSeparationMinutes: 20, albumSeparationMinutes: 30 }],
  ],
  prepare: [
    ["gentle", "Older computer", "One track at a time, with more time for each.", { parallelJobs: 1, jobTimeoutSeconds: 300 }],
    ["fast", "Fast computer", "Four tracks at a time.", { parallelJobs: 4 }],
    ["quality", "Higher quality", "Converted tracks are larger and sound better.", { convertBitrateKbps: 256 }],
  ],
  schedule: [["month", "A month ahead", "The public schedule shows thirty days.", { publicWindowDays: 30, publicMaxShows: 1_000 }]],
  autoDj: [["ahead", "Plan further ahead", "Lines up half an hour of music. Playlist changes still apply at once.", { lookaheadSeconds: 1_800, maxNewItems: 40 }]],
  station: [["slow", "Slow connections", "Screens wait thirty seconds for an answer.", { requestTimeoutSeconds: 30 }]],
  player: [
    ["ask", "Ask if still listening", "After two quiet hours, asks and pauses if nobody answers.", { idlePromptEnabled: true }],
    ["thrifty", "Fewer requests", "Open pages check less often while nothing changes.", { homeRefreshMs: 120_000, offAirRecheckMs: 120_000 }],
  ],
  listenerVoice: [
    ["fast", "Reconnect fast", "Retries a lost voice connection sooner.", { retryBaseMs: 1_000, retryMaxMs: 20_000 }],
    ["thrifty", "Retry less", "Waits longer between tries.", { retryBaseMs: 5_000, retryMaxMs: 180_000, recheckMs: 120_000 }],
  ],
  embed: [
    ["dark", "Always dark", "The embedded player is dark on every site.", { theme: "dark" }],
    ["light", "Always light", "The embedded player is light on every site.", { theme: "light" }],
  ],
  images: [
    ["sharp", "Sharper pictures", "Larger, clearer pictures that take more space.", { maxDimensionPx: 2_048, qualityPercent: 92, maxUploadBytes: 3_000_000 }],
    ["small", "Smaller files", "Smaller pictures that load faster.", { maxDimensionPx: 512, qualityPercent: 75 }],
  ],
  updates: [["off", "No update checks", "Never looks for new releases.", { checkEnabled: false }]],
  studioDefaults: [
    ["quiet", "No silence warning", "The studio does not watch for dead air.", { deadAirEnabled: false }],
    ["flat", "No music lowering", "The music keeps its level while the DJ talks.", { duckingEnabled: false }],
  ],
  history: [
    ["month", "Keep a month", "Older plays are removed.", { retentionDays: 30 }],
    ["years", "Keep two years", "A longer list of what was played.", { retentionDays: 730 }],
  ],
  replays: [
    ["silent", "Without the voice", "Saves the music of a show but not the DJ.", { recordVoice: false }],
    ["rich", "Better voice sound", "Records the voice in higher quality, using more storage.", { voiceBitsPerSecond: 128_000 }],
    ["off", "No replays", "Live shows are not saved.", { recordShows: false }],
  ],
  screenTiming: [["light", "Easier on slow devices", "Meters and screens update half as often.", { deskLookMs: 400, deskFollowLookMs: 400, replayLookMs: 500, audioCheckDrawMs: 200, stillMeterMs: 2_000 }]],
};

/** The choices of one group, the shipped values first. Empty for a group that has none. */
export function presetsOf(key: SettingsGroupKey): readonly SettingsPreset[] {
  const about = STANDARD[key];
  if (about === undefined) return [];
  const shipped = SETTINGS_GROUPS[key].defaults as object;
  const others = (CHOICES[key] ?? []) as readonly (readonly [string, string, string, object])[];
  return [
    { id: "standard", name: "Standard", about, values: shipped },
    ...others.map(([id, name, text, changes]) => ({ id, name, about: text, values: { ...shipped, ...changes } })),
  ];
}

/** The names people read. A group not listed here shows its own name spelled out. */
export const GROUPS: Readonly<Record<string, readonly [title: string, about: string]>> = {
  playback: ["Playback", "How a listener's player loads, recovers and reconnects."],
  player: ["Player", "The \"Are you still listening?\" question and other player timings."],
  driftServo: ["Keeping in time", "How a player that drifts from the schedule is corrected."],
  deviceTiers: ["Slow devices", "When a struggling device switches to a lighter mix."],
  transitions: ["Crossfades", "Fade length and tempo matching between tracks."],
  loudness: ["Loudness", "How tracks are brought to the same level."],
  voiceBed: ["DJ voice", "How speech is evened out before it goes on air."],
  trackSelection: ["Track choice", "How Auto-DJ weighs one track against another."],
  autoDj: ["Auto-DJ", "How far ahead the running order is filled."],
  clocks: ["Clocks", "How players agree on the time."],
  tabOwnership: ["Several tabs", "What happens when the station is open twice."],
  listenerVoice: ["Listening to live voice", "How a listener's player keeps the DJ's voice connected."],
  screenTiming: ["Screen timings", "How often screens look, redraw, wait and try again."],
  embed: ["Embedded player", "The player other websites can show."],
  voice: ["Voice providers", "Timeouts and counting for live voice. The order of providers is on the Voice page."],
  studioProtocol: ["Studio messages", "Limits on what the studio sends."],
  studioLease: ["Studio control", "How long a DJ keeps the studio without a sign of life."],
  library: ["Library", "Page sizes and upload limits."],
  images: ["Pictures", "Size and quality of uploaded pictures."],
  prepare: ["Preparing tracks", "How a browser measures a track before upload."],
  playlists: ["Playlists", "Page sizes and limits."],
  schedule: ["Schedule", "How many shows there may be and what the public page lists."],
  accounts: ["Accounts", "Rules for usernames, passwords and reset codes."],
  security: ["Security", "Sign-in sessions and other protections."],
  storage: ["File storage", "Upload and clean-up limits."],
  audit: ["Audit log", "How long entries are kept."],
  history: ["Play history", "How long the list of played tracks is kept."],
  replays: ["Replays", "Whether live shows are saved for replay, and the limits of what is kept."],
  server: ["Server", "Caching and time limits."],
  http: ["Requests", "Which websites may call the station and how big a request may be."],
  rateLimits: ["Request limits", "How many times one visitor may do something in a set time."],
};

/** Groups with a page of their own. */
export const OWN_PAGE: ReadonlySet<string> = new Set(["station", "appearance", "homepage", "rotation", "updates", "studioDefaults", "modules"]);

const MODULE_LABELS: Readonly<Record<string, string>> = {
  playWithoutDj: "Play requests when no DJ is live",
  visitorWaitMinutes: "Wait between requests from one listener (minutes)",
  betweenRequestsMinutes: "Wait between any two requests (minutes)",
  sameSongMinutes: "Same song again after (minutes)",
  sameArtistMinutes: "Same artist again after (minutes)",
  maxWaiting: "Most requests waiting at once",
  waitingHours: "Drop a request after (hours)",
  studioCheckSeconds: "Studio checks for requests every (seconds)",
  votesPerAddress: "Most votes on one song from one address a day",
  blockedCountryCodes: "Blocked countries (two-letter codes, such as FR, DE)",
  countryHeaderName: "Country header set by your proxy (leave empty on Cloudflare)",
  copyrightContact: "Copyright contact shown on the home page",
  claimsListed: "Most complaints listed",
};

const LABELS: Readonly<Record<string, string>> = {
  defaultTtlSeconds: "Time a DJ has to reconnect (seconds)",
  deadAirEnabled: "Watch for dead air",
  deadAirSeconds: "Silence that counts as dead air (seconds)",
  deadAirLevelDb: "Level that counts as silence (dB)",
  padCount: "Number of jingle pads",
  botCheck: "Bot check on sign-in and live voice (needs the two keys on the host)",
  micLowDb: "Audio check: too low under (dB)",
  micHighDb: "Audio check: too high over (dB)",
  levellerEnabled: "Even out the DJ's voice (speech only)",
  thresholdDb: "Voice is turned down above (dB)",
  kneeDb: "How gradually that starts (dB)",
  ratio: "How strongly loud parts are turned down (to 1)",
  attackSec: "Time to turn a loud voice down (seconds)",
  releaseSec: "Time to let it back up (seconds)",
  duckingEnabled: "Lower the music under the live voice",
  recordShows: "Save live shows for replay",
  maxTracks: "Most tracks kept in one replay",
  allowJumping: "Listeners may jump inside replays",
  recordVoice: "Record the DJ's voice with a show (needs file storage)",
  voiceSegmentSeconds: "Length of each voice file (seconds)",
  voiceBitsPerSecond: "Recording quality (bits per second)",
  maxVoiceSegmentBytes: "Largest voice file accepted (bytes)",
  maxVoiceSegments: "Most voice files in one replay",
  voiceUploadLinkSeconds: "How long an upload link works (seconds)",
  voiceLateSeconds: "How long after a show its last voice files are accepted (seconds)",
  voiceDeletesPerRequest: "Voice files removed per request when a replay is deleted",
  maxDescriptionLength: "Longest description",
  duckMusicPercent: "Music level under the voice (percent)",
  duckOpenDb: "Voice that lowers the music (dB)",
  duckCloseDb: "Quiet that lets the music back (dB)",
  duckAttackMs: "Time before the music lowers (ms)",
  duckHoldMs: "Pause in talking the music waits out (ms)",
  duckReleaseMs: "Time for the music to come back (ms)",
  deskLookMs: "How often the desk reads its decks (ms)",
  deskFollowLookMs: "How often a player follows the desk (ms)",
  replayLookMs: "How often a replay moves on (ms)",
  replayListenMs: "How often a replay listens for speech (ms)",
  duckLookMs: "How often the player listens for speech (ms)",
  crossfadeStepMs: "Step of a voice connection fade (ms)",
  deadAirLookMs: "How often the studio checks for silence (ms)",
  stillMeterMs: "Level meter redraw with reduced motion (ms)",
  audioCheckDrawMs: "Audio check meter redraw (ms)",
  livePageLookMs: "How often the Live page reads the microphone (ms)",
  tabFadeStepMs: "Step of the fade between tabs (ms)",
  healthFrameWindowMs: "How long smoothness is measured (ms)",
  searchPauseMs: "Pause in typing before a search (ms)",
  onNowTickMs: "How often \"On now\" moves (ms)",
  showCheckFallbackMs: "Wait before asking for the next show again (ms)",
  cohostLookSeconds: "How often a host looks for co-hosts (seconds)",
  recordRetryMs: "First wait before recording is sent again (ms)",
  recordTries: "Tries for each recording piece",
  recordRequestMs: "Longest recording request (ms)",
  audioResumeWaitMs: "Wait for the browser to allow sound (ms)",
  uploadEstimateAfterMs: "Show time left after adding files for (ms)",
  lastRetryDelayMs: "Wait before the last retry, 0 to skip it (ms)",
};

const UNITS: Readonly<Record<string, string>> = { ms: "ms", seconds: "seconds", minutes: "minutes", days: "days", bytes: "bytes", percent: "percent", db: "dB", lufs: "LUFS", px: "pixels" };

/** `preloadLeadMs` reads "Preload lead (ms)"; `admin.users.read` reads "Admin users read". */
export function labelOf(name: string): string {
  const fixed = LABELS[name] ?? MODULE_LABELS[name];
  if (fixed !== undefined) return fixed;
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/\./g, " ").toLowerCase().split(" ");
  const unit = words.length > 1 ? UNITS[words[words.length - 1] ?? ""] : undefined;
  const text = (unit === undefined ? words : words.slice(0, -1)).join(" ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${unit === undefined ? "" : ` (${unit})`}`;
}

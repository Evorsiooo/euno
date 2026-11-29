/**
 * `core/` public boundary.
 *
 * Guarantees: zero UI framework coupling, zero DOM globals, zero cloud vendor
 * SDK imports, and zero optional module imports.
 */
export {
  clampInteger,
  computeClockSnapshot,
  computeProgressPermille,
  computeRemainingMs,
  selectBestClockSnapshot,
  toSafeIntegerMs,
  toServerTimeUtcMs,
  type ClockPingSample,
  type ClockSyncSnapshot,
} from "./clock/serverClock";

/** Time display: one way of writing a length or a clock on every screen. */

function written(total: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor(total / 60) % 60;
  return hours === 0 ? `${minutes}:${two(total % 60)}` : `${hours}:${two(minutes)}:${two(total % 60)}`;
}

const seconds = (ms: number, round: (value: number) => number): number => (Number.isFinite(ms) && ms > 0 ? round(ms / 1_000) : 0);

/** A clock that runs: 0:25, 12:04, 1:02:03. Counts whole seconds that have passed. */
export const clockText = (ms: number): string => written(seconds(ms, Math.floor));

/** How long something is, to the nearest second. */
export const lengthText = (ms: number): string => written(seconds(ms, Math.round));

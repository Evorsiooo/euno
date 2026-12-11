/**
 * Tempo matching math (ADR 0001, decision 9).
 *
 * A track that comes in plays at `ratio` from its start through the end of the
 * overlap with the track going out (`holdMs`), then eases linearly back to
 * rate 1 over `returnMs`. Pure integer-friendly functions: the same ones are
 * used by the server planner (to size the item's wall-clock duration) and by
 * the listener machine (to know where a deck should be at any time).
 */

/** The speed plan of one item. Times are wall-clock ms counted from the item's start. */
export interface TempoShape {
  /** Rate held through the overlap. `1` means no tempo matching. */
  readonly ratio: number;
  /** How long the ratio is held from the item's start. */
  readonly holdMs: number;
  /** How long the linear return to rate 1 takes after the hold. */
  readonly returnMs: number;
}

/** True when the shape changes the rate at all. */
export function isTempoActive(shape: TempoShape): boolean {
  return shape.ratio !== 1;
}

/** Wall-clock ms after the item's start at which the rate is back to 1. */
export function tempoEndMs(shape: TempoShape): number {
  return isTempoActive(shape) ? shape.holdMs + shape.returnMs : 0;
}

/** The planned rate `elapsedMs` after the item's start. */
export function rateAt(shape: TempoShape, elapsedMs: number): number {
  if (!isTempoActive(shape) || elapsedMs <= shape.holdMs) {
    return shape.ratio;
  }
  const into = elapsedMs - shape.holdMs;
  if (into >= shape.returnMs) {
    return 1;
  }
  return shape.ratio + ((1 - shape.ratio) * into) / shape.returnMs;
}

/** Media ms played in `elapsedMs` of wall-clock time from the item's start (the integral of the rate). */
export function mediaAdvanceMs(shape: TempoShape, elapsedMs: number): number {
  const elapsed = Math.max(0, elapsedMs);
  if (!isTempoActive(shape)) {
    return elapsed;
  }
  const { ratio, holdMs, returnMs } = shape;
  if (elapsed <= holdMs) {
    return ratio * elapsed;
  }
  const held = ratio * holdMs;
  const into = Math.min(elapsed - holdMs, returnMs);
  const ramped = ratio * into + ((1 - ratio) * into * into) / (2 * returnMs || 1);
  return held + ramped + Math.max(0, elapsed - holdMs - returnMs);
}

/** Inverse of {@link mediaAdvanceMs}: wall-clock ms needed to play `mediaMs` of media from the item's start. */
export function wallClockForMediaMs(shape: TempoShape, mediaMs: number): number {
  const media = Math.max(0, mediaMs);
  if (!isTempoActive(shape)) {
    return media;
  }
  const { ratio, holdMs, returnMs } = shape;
  const held = ratio * holdMs;
  if (media <= held) {
    return media / ratio;
  }
  const rampMedia = ((ratio + 1) / 2) * returnMs;
  if (media <= held + rampMedia) {
    const q = media - held;
    const a = (1 - ratio) / (2 * returnMs);
    return holdMs + (2 * q) / (ratio + Math.sqrt(ratio * ratio + 4 * a * q));
  }
  return holdMs + returnMs + (media - held - rampMedia);
}

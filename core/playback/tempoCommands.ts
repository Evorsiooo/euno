/**
 * Commands that carry out an item's tempo plan on a deck: the speed it plays
 * at now, and the return to speed 1 after the overlap. The plan itself
 * is pure math in `tempo.ts`; this only turns it into host instructions.
 */
import { utcPlus, type UtcMs } from "../clock/time";
import { emit, type Run } from "./run";
import { plannedRate, tempoEndUtcMs } from "./timeline";
import { type DeckId, type TimelineItem } from "./types";

/**
 * Sets the deck's speed for `utc` and schedules the return to 1. Does nothing
 * for an item that is not tempo matched. The host runs the return on its own,
 * so the machine never steps the rate on wakes (a background tab may wake rarely).
 */
export function emitTempoPlan(run: Run, deck: DeckId, generation: number, item: TimelineItem, utc: UtcMs): void {
  if (item.tempoRatio === 1 || utc >= tempoEndUtcMs(item)) {
    return;
  }
  emit(run, { type: "set_deck_rate", deck, rate: plannedRate(item, utc) });
  emit(run, {
    type: "ramp_deck_rate",
    deck,
    generation,
    fromRate: item.tempoRatio,
    toRate: 1,
    startsAtUtcMs: utcPlus(item.startUtcMs, item.tempoHoldMs),
    durationMs: item.tempoReturnMs,
  });
}

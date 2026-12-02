/** A step-by-step driver: sends events with explicit monotonic times and exposes the last result. */
import {
  createPlaybackState,
  monoMs,
  parseScheduledTimeline,
  reducePlayback,
  utcMs,
  type PlaybackCommand,
  type PlaybackEvent,
  type PlaybackMachineConfig,
  type PlaybackState,
  type PlaybackTransition,
  type ScheduledTimelineItem,
} from "../../../core";
import { SERVER_OFFSET_MS } from "./playbackSim";

export class Rig {
  state: PlaybackState = createPlaybackState({ channelId: "ch-1" });
  last: PlaybackTransition | null = null;
  constructor(private readonly config: PlaybackMachineConfig) {}
  send(event: PlaybackEvent): PlaybackTransition {
    this.last = reducePlayback(this.state, event, this.config);
    this.all.push(...this.last.commands);
    this.state = this.last.state;
    return this.last;
  }
  start(items: readonly ScheduledTimelineItem[], at = 1_000): void {
    this.send({ type: "user_play", now: monoMs(at) });
    this.send({ type: "audio_unlocked", now: monoMs(at) });
    this.send({ type: "timeline_loaded", now: monoMs(at), items: parseScheduledTimeline(items).items, serverNowUtcMs: utcMs(SERVER_OFFSET_MS + at) });
  }
  ready(deck: "A" | "B", at: number): PlaybackTransition {
    const generation = this.state.decks[deck].slot?.generation ?? -1;
    return this.send({ type: "deck_ready", now: monoMs(at), deck, generation, durationMs: 100_000 });
  }
  all: PlaybackCommand[] = [];
  wake(): number | null {
    return this.last?.nextWakeMono ?? null;
  }
}

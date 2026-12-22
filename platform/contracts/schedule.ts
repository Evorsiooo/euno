import type { ShowRule } from "../../core";

/** A show as stored: the rule plus when it was first saved. */
export interface StoredShow extends ShowRule {
  readonly createdAtUtcMs: number;
  /** What Auto-DJ plays during the show when no DJ is live; null for the usual rotation. */
  readonly playlistId: string | null;
}

/** Every show and the revision they were read at. A write must name the revision it was based on. */
export interface ScheduleSnapshot {
  readonly revision: number;
  readonly shows: readonly StoredShow[];
}

/**
 * Where shows are kept. Writes are guarded: they apply only when nobody else wrote since `expectedRevision` was read, so
 * a check made on a snapshot (for example "this show overlaps nothing") still holds when the write lands.
 */
export interface ScheduleStore {
  /** The shows of one channel; `null` reads every channel. The revision covers the whole table. */
  read(channelId?: string | null): Promise<ScheduleSnapshot>;
  /** Adds the show to a channel's schedule or replaces the one with the same id. False when the schedule changed since `expectedRevision`; nothing is written then. */
  save(show: StoredShow, expectedRevision: number, channelId?: string): Promise<boolean>;
  /** False when the schedule changed since `expectedRevision`; nothing is changed then. Removing an unknown id is a success. */
  remove(id: string, expectedRevision: number): Promise<boolean>;
}

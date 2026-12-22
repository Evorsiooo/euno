export interface ReplayTrack {
  /** Milliseconds from the start of the show. A track already playing when it began is negative. */
  readonly atMs: number;
  readonly trackId: string;
  readonly title: string;
  readonly artist: string;
  readonly durationMs: number;
  readonly isJingle: boolean;
}

export interface Replay {
  readonly id: string;
  readonly channelId: string;
  readonly hostUserId: string;
  readonly hostName: string;
  readonly title: string;
  readonly description: string;
  readonly startedAtUtcMs: number;
  readonly seenAtUtcMs: number;
  /** Null while the show is on. */
  readonly endedAtUtcMs: number | null;
  readonly published: boolean;
  readonly allowJumping: boolean;
}

export type NewReplay = Pick<Replay, "id" | "channelId" | "hostUserId" | "hostName" | "title" | "startedAtUtcMs">;
export type ReplayEdit = Partial<Pick<Replay, "title" | "description" | "published" | "allowJumping">>;

/** One file of the DJ's voice, and where it sits on the show's clock. */
export interface ReplayVoiceFile {
  readonly storedObjectId: string;
  readonly targetId: string;
  readonly objectKey: string;
}

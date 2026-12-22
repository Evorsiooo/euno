import { field } from "../session/json";

/** One provider's way into a voice room, as `/api/voice/listen` and `/api/studio/voice/join` answer it. */
export type VoiceJoin = {
  readonly providerId: string;
  readonly clientKind: string;
  readonly endpoint: string | null;
  readonly token: string;
  readonly expiresAtUtcMs: number;
  readonly roomRef: string;
};

/** Reads a join from a server answer, or null when it is not one. */
export function readJoin(join: unknown): VoiceJoin | null {
  const providerId = field(join, "providerId");
  const clientKind = field(join, "clientKind");
  const endpoint = field(join, "endpoint");
  const token = field(join, "token");
  const expiresAtUtcMs = field(join, "expiresAtUtcMs");
  const roomRef = field(join, "roomRef");
  if (typeof providerId !== "string" || typeof clientKind !== "string" || typeof token !== "string") return null;
  if (typeof roomRef !== "string" || typeof expiresAtUtcMs !== "number") return null;
  if (endpoint !== null && typeof endpoint !== "string") return null;
  return { providerId, clientKind, endpoint, token, expiresAtUtcMs, roomRef };
}

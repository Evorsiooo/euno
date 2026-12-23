import { send as sendRequest } from "../../../entities/http/send";
import { currentStation } from "../../../entities/station/station";
import { field } from "../../../entities/session/json";
import { readJoin, type VoiceJoin } from "../../../entities/voice/join";
import type { Send } from "./api";

export type VoiceState = { readonly activeProviderId: string | null; readonly plan: string; readonly listenersPaused: boolean };

export type VoiceApi = {
  /** The DJ's join, with a second one to pre-connect when a provider switch is near. Null when it could not be had. */
  join(timeoutMs: number): Promise<{ readonly join: VoiceJoin; readonly backup: VoiceJoin | null } | null>;
  state(timeoutMs: number): Promise<VoiceState | null>;
};

/** True only when the station says it has no live voice service at all. */
export async function noLiveVoice(channelId: string, send: Send = sendRequest): Promise<boolean> {
  const reply = await send("POST", "/api/studio/voice/state", { channelId }, AbortSignal.timeout(currentStation().requestTimeoutSeconds * 1_000)).catch(() => null);
  return reply?.status === 200 && field(reply.body, "available") === false;
}

export function voiceApi(channelId: string, send: Send = sendRequest): VoiceApi {
  const post = async (path: string, timeoutMs: number) => {
    const reply = await send("POST", path, { channelId }, AbortSignal.timeout(timeoutMs)).catch(() => null);
    return reply?.status === 200 ? reply.body : null;
  };
  return {
    async join(timeoutMs) {
      const body = await post("/api/studio/voice/join", timeoutMs);
      const join = readJoin(field(body, "join"));
      return join === null ? null : { join, backup: readJoin(field(body, "backup")) };
    },
    async state(timeoutMs) {
      const body = await post("/api/studio/voice/state", timeoutMs);
      const activeProviderId = field(body, "activeProviderId");
      const plan = field(body, "plan");
      if (typeof plan !== "string" || (activeProviderId !== null && typeof activeProviderId !== "string")) return null;
      return { activeProviderId: activeProviderId ?? null, plan, listenersPaused: field(body, "listenersPaused") === true };
    },
  };
}

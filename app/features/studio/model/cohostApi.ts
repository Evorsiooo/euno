/** A co-host's side of the show's voice, in the shape the DJ voice client takes: the client is the same for both. */
import { send as sendRequest } from "../../../entities/http/send";
import { field } from "../../../entities/session/json";
import { readJoin } from "../../../entities/voice/join";
import type { Send } from "./api";
import type { VoiceApi } from "./voiceApi";

/** Why this browser is no longer co-hosting: taken out (or the show ended), or not let in. */
export type CohostEnd = "gone" | "refused";

export function cohostApi(channelId: string, onEnd: (why: CohostEnd) => void, send: Send = sendRequest): VoiceApi & { leave(timeoutMs: number): Promise<void> } {
  const post = async (action: string, timeoutMs: number) => {
    const reply = await send("POST", `/api/studio/cohosts/${action}`, { channelId }, AbortSignal.timeout(timeoutMs)).catch(() => null);
    // Signed out, or no longer allowed to: not a lost connection, so the microphone does not wait for it to come back.
    if (action !== "leave" && (reply?.status === 401 || reply?.status === 403)) onEnd("gone");
    return reply?.status === 200 ? reply.body : null;
  };
  return {
    async join(timeoutMs) {
      const body = await post("join", timeoutMs);
      if (field(body, "status") === "refused") onEnd("refused");
      if (field(body, "status") === "ended") onEnd("gone");
      const join = readJoin(field(body, "join"));
      return join === null ? null : { join, backup: null };
    },
    async state(timeoutMs) {
      const body = await post("state", timeoutMs);
      if (field(body, "in") === false) onEnd("gone");
      const activeProviderId = field(body, "activeProviderId");
      if (field(body, "in") !== true || (activeProviderId !== null && typeof activeProviderId !== "string")) return null;
      return { activeProviderId: activeProviderId ?? null, plan: "stay", listenersPaused: field(body, "listenersPaused") === true };
    },
    async leave(timeoutMs) {
      await post("leave", timeoutMs);
    },
  };
}

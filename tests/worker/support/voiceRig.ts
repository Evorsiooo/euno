import { LocalVoiceTransport } from "../../../platform/adapters/local/LocalVoiceTransport";
import { SqlVoiceSessionStore, VoiceRouter } from "../../../platform/adapters/voice";
import type { VoiceBudgetState, VoiceTransport, VoiceUsageEvent } from "../../../platform/contracts";
import { VOICE_GROUP, type SettingsOf } from "../../../platform/settings";
import { VoiceShowService } from "../../../worker/voiceShows";
import { openTestDatabase } from "./services";

export const NOW = 1_700_000_000_000;

export function rig(options: { settings?: Partial<SettingsOf<"voice">>; transports?: VoiceTransport[] } = {}) {
  const budget: Record<string, VoiceBudgetState> = { a: "ok", b: "ok" };
  const events: VoiceUsageEvent[] = [];
  const logs: string[] = [];
  const clock = { now: NOW };
  const transports = options.transports ?? ["a", "b"].map((id) => new LocalVoiceTransport({ providerId: id, nowFn: () => clock.now }));
  const router = new VoiceRouter({
    transports,
    budget: { state: async (id) => budget[id] ?? "exhausted" },
    usage: { record: (event) => void events.push(event) },
    log: (d) => logs.push(d),
    nowFn: () => clock.now,
  });
  const db = openTestDatabase();
  const store = new SqlVoiceSessionStore(db);
  let ids = 0;
  const service = new VoiceShowService({
    router,
    store,
    settings: { get: async () => ({ ...VOICE_GROUP.defaults, ...options.settings }) },
    log: (d) => logs.push(d),
    nowFn: () => clock.now,
    newId: () => `show-${++ids}`,
  });
  return { service, router, store, budget, events, logs, clock, db };
}


import type { Page } from "@playwright/test";

export type AudioChaosMode = "suspended" | "interrupted";

/**
 * Injects an AudioContext stub override before page scripts execute so tests can
 * verify UI/shell resilience when mobile/WebKit environments suspend or
 * interrupt WebAudio output.
 */
export async function installAudioContextChaosHook(
  page: Page,
  mode: AudioChaosMode,
): Promise<void> {
  await page.addInitScript((chaosState: AudioChaosMode) => {
    class ChaosAudioContext {
      readonly state: string = chaosState;
      async resume(): Promise<void> {
        if (chaosState === "interrupted") {
          throw new DOMException("Audio session interrupted", "InvalidStateError");
        }
      }
      async close(): Promise<void> {}
    }

    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      writable: true,
      value: ChaosAudioContext,
    });
  }, mode);
}

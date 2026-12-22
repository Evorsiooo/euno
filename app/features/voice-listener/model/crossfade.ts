import type { ListenerVoiceDriver } from "./driver";

/** How far apart the volume steps are, in ms: close enough to sound like a smooth fade. */
const STEP_MS = 50;

export type CrossfadeDeps = {
  readonly from: ListenerVoiceDriver;
  readonly to: ListenerVoiceDriver;
  readonly fadeMs: number;
  /** The listener's voice volume, read at each step so a change during the fade is kept. */
  readonly volume: () => number;
  readonly setTimeout: (fn: () => void, ms: number) => unknown;
  readonly clearTimeout: (handle: unknown) => void;
};

/**
 * Fades `from` out while `to` fades in, then leaves `from`. Returns a function that ends the fade at once (the listener
 * stopped, or the show moved again); calling it after the fade ended does nothing.
 */
export function startCrossfade({ from, to, fadeMs, volume, ...timers }: CrossfadeDeps): () => Promise<void> {
  const steps = Math.max(1, Math.ceil(fadeMs / STEP_MS));
  let step = 0;
  let handle: unknown = null;
  let ended = false;
  const end = async (): Promise<void> => {
    if (ended) return;
    ended = true;
    timers.clearTimeout(handle);
    to.setVolume?.(volume());
    await from.disconnect().catch(() => undefined);
  };
  const next = (): void => {
    handle = timers.setTimeout(() => {
      step += 1;
      if (step >= steps) return void end();
      to.setVolume?.((volume() * step) / steps);
      from.setVolume?.(volume() * (1 - step / steps));
      next();
    }, fadeMs / steps);
  };
  next();
  return end;
}

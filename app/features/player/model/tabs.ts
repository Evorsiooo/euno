import { createTabOwnershipState, TabOwnershipDriver, type ChannelLike, type LockManagerLike, type TabOwnershipCommand } from "../../../../core";

/** How often a fade steps. Fine enough to sound smooth; a throttled page steps less often and still ends. */
const FADE_STEP_MS = 30;

/** The part of the player that tab ownership drives. */
export type OwnedPlayer = {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => { readonly wantsPlay: boolean };
  readonly setFade: (share: number) => void;
  readonly yieldPlayback: () => void;
};

export type TabsOptions = {
  readonly tabId: string;
  readonly channelId: string;
  readonly locks: LockManagerLike | undefined;
  readonly channel: ChannelLike | undefined;
  readonly handoffFadeMs: number;
  readonly timers: { setInterval(run: () => void, ms: number): number; clearInterval(id: number): void };
  readonly monoNow: () => number;
  /** Whether a tab of this station holds the lock already: a tab that has just been opened has heard no claim. */
  readonly heldElsewhere?: () => Promise<boolean>;
};

export const tabLockName = (channelId: string): string => `euno-playback:${channelId}`;

/**
 * One playing tab: pressing Play claims the station for this tab, and the tab that had it fades out and pauses.
 * Where the browser cannot arrange that, each tab plays on its own. Returns the way to stop.
 */
export function keepOneTabPlaying(player: OwnedPlayer, o: TabsOptions): () => void {
  let timer: number | undefined;
  const stopFade = (): void => {
    if (timer !== undefined) o.timers.clearInterval(timer);
    timer = undefined;
    player.setFade(1);
  };
  const fade = (from: number, to: number, ms: number, done: () => void): void => {
    stopFade();
    if (ms <= 0) return done();
    const start = o.monoNow();
    player.setFade(from);
    timer = o.timers.setInterval(() => {
      const part = Math.min(1, (o.monoNow() - start) / ms);
      player.setFade(from + (to - from) * part);
      if (part < 1) return;
      if (timer !== undefined) o.timers.clearInterval(timer);
      timer = undefined;
      done();
    }, FADE_STEP_MS);
  };

  const onCommand = (command: TabOwnershipCommand): void => {
    if (command.type === "start_playback_fade_in") fade(0, 1, command.fadeMs, () => player.setFade(1));
    else if (command.type === "fade_out_and_pause") fade(1, 0, command.fadeMs, () => driver.send({ type: "fade_done" }));
    else if (command.type === "pause_playback_immediate") {
      player.yieldPlayback();
      stopFade();
    }
  };
  const driver = new TabOwnershipDriver({
    state: createTabOwnershipState(o.tabId, { handoffFadeMs: o.handoffFadeMs }),
    locks: o.locks,
    channel: o.channel,
    lockName: tabLockName(o.channelId),
    onCommand,
  });

  let wanted = false;
  const follow = (): void => {
    const next = player.getSnapshot().wantsPlay;
    if (next === wanted) return;
    wanted = next;
    // A claim in the middle of a fade-out calls the fade off.
    if (next) stopFade();
    if (!next) return driver.send({ type: "release" });
    void claim();
  };
  const claim = async (): Promise<void> => {
    const held = o.heldElsewhere === undefined ? false : await o.heldElsewhere().catch(() => false);
    // Pause may have been pressed while the browser was asked.
    if (!wanted) return;
    // Only the fact that there is another owner matters: it makes this tab fade in.
    if (held) driver.send({ type: "peer_claim", peerTabId: "another" });
    driver.send({ type: "claim" });
  };
  const unsubscribe = player.subscribe(follow);
  follow();

  return () => {
    unsubscribe();
    stopFade();
    driver.close();
  };
}

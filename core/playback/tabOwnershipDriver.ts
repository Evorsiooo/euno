/**
 * Connects the tab ownership rule to the browser: one Web Lock per station
 * and one `BroadcastChannel` message. The browser objects are passed in, so
 * this file touches no globals and runs against fakes in tests.
 */
import {
  reduceTabOwnership,
  type TabChannelMessage,
  type TabOwnershipCommand,
  type TabOwnershipEvent,
  type TabOwnershipState,
} from "./tabOwnership";

/** The part of `navigator.locks` this driver uses. */
export interface LockManagerLike {
  request(
    name: string,
    options: { readonly steal: boolean },
    callback: () => Promise<void>,
  ): Promise<unknown>;
}

/** The part of `BroadcastChannel` this driver uses. */
export interface ChannelLike {
  postMessage(message: TabChannelMessage): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  close(): void;
}

export interface TabOwnershipDriverOptions {
  readonly state: TabOwnershipState;
  /** `navigator.locks`, or `undefined` where it does not exist. */
  readonly locks: LockManagerLike | undefined;
  /** `undefined` where `BroadcastChannel` does not exist: the old owner then learns of the takeover from the lock alone. */
  readonly channel: ChannelLike | undefined;
  /** The lock name; one per station, so tabs of other stations do not compete. */
  readonly lockName: string;
  /** Receives the commands the driver cannot carry out itself (fades and pauses). */
  readonly onCommand: (command: TabOwnershipCommand) => void;
}

function isClaimMessage(data: unknown): data is TabChannelMessage {
  if (typeof data !== "object" || data === null) {
    return false;
  }
  const record = data as Record<string, unknown>;
  return record["type"] === "tab_claim" && typeof record["tabId"] === "string";
}

/** Runs the ownership rule for one tab. */
export class TabOwnershipDriver {
  private current: TabOwnershipState;
  private releaseHeldLock: (() => void) | null = null;
  private closed = false;
  /** Identifies the latest lock request, so a late answer to an older one is ignored. */
  private requestId = 0;
  private readonly options: TabOwnershipDriverOptions;

  constructor(options: TabOwnershipDriverOptions) {
    this.options = options;
    this.current = options.state;
    if (options.channel) {
      options.channel.onmessage = (event) => {
        if (isClaimMessage(event.data)) {
          this.send({ type: "peer_claim", peerTabId: event.data.tabId });
        }
      };
    }
    if (options.locks === undefined) {
      this.send({ type: "locks_unavailable" });
    }
  }

  get state(): TabOwnershipState {
    return this.current;
  }

  /** Feeds one event to the rule and carries out what it asks for. */
  send(event: TabOwnershipEvent): void {
    if (this.closed) {
      return;
    }
    const { state, commands } = reduceTabOwnership(this.current, event);
    this.current = state;
    for (const command of commands) {
      this.run(command);
    }
  }

  /** Gives up the lock and stops listening. Call when the tab goes away. */
  close(): void {
    this.send({ type: "release" });
    this.closed = true;
    if (this.options.channel) {
      this.options.channel.onmessage = null;
      this.options.channel.close();
    }
  }

  private run(command: TabOwnershipCommand): void {
    switch (command.type) {
      case "request_lock":
        this.requestLock();
        return;
      case "release_lock":
        this.releaseHeldLock?.();
        this.releaseHeldLock = null;
        return;
      case "broadcast":
        this.options.channel?.postMessage(command.message);
        return;
      default:
        this.options.onCommand(command);
    }
  }

  private requestLock(): void {
    const { locks, lockName } = this.options;
    if (locks === undefined) {
      this.send({ type: "locks_unavailable" });
      return;
    }
    const id = ++this.requestId;
    let pending: Promise<unknown>;
    try {
      // `steal`: the tab that asks last wins; the previous holder's request ends with an AbortError.
      pending = locks.request(lockName, { steal: true }, () => {
        if (this.closed || id !== this.requestId) {
          // The tab went away, or asked again, while the request waited: do not hold the lock.
          return Promise.resolve();
        }
        const held = new Promise<void>((resolve) => {
          this.releaseHeldLock = resolve;
        });
        this.send({ type: "lock_granted" });
        return held;
      });
    } catch {
      this.send({ type: "locks_unavailable" });
      return;
    }
    pending.then(
      () => {
        // Released by this tab on purpose: the rule already knows.
      },
      (error: unknown) => {
        if (id !== this.requestId) {
          return;
        }
        if (error instanceof Error && error.name === "AbortError") {
          this.releaseHeldLock = null;
          this.send({ type: "lock_lost" });
        } else {
          this.send({ type: "locks_unavailable" });
        }
      },
    );
  }
}

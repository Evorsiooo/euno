import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createTabOwnershipState,
  mayPlay,
  TabOwnershipDriver,
  type ChannelLike,
  type LockManagerLike,
  type TabChannelMessage,
  type TabOwnershipCommand,
} from "../../core";

/** A lock manager with the Web Locks `steal` rule: a new holder ends the old holder's request with an AbortError. */
class FakeLocks implements LockManagerLike {
  private holder: { reject: (e: Error) => void; resolve: () => void } | null = null;
  failWith: Error | null = null;
  throwSync = false;
  request(_name: string, _o: { steal: boolean }, cb: () => Promise<void>): Promise<unknown> {
    if (this.throwSync) {
      throw new Error("insecure context");
    }
    if (this.failWith) {
      return Promise.reject(this.failWith);
    }
    return new Promise((resolve, reject) => {
      const previous = this.holder;
      if (previous) {
        const abort = new Error("stolen");
        abort.name = "AbortError";
        previous.reject(abort);
      }
      const held = cb();
      this.holder = { reject, resolve: () => resolve(undefined) };
      void held.then(() => {
        this.holder?.resolve();
        this.holder = null;
      });
    });
  }
}

/** A shared channel: a message from one tab reaches the others. */
class FakeBus {
  readonly ends: FakeChannel[] = [];
  end(): FakeChannel {
    const c = new FakeChannel(this);
    this.ends.push(c);
    return c;
  }
}
class FakeChannel implements ChannelLike {
  onmessage: ((event: { readonly data: unknown }) => void) | null = null;
  closed = false;
  constructor(private readonly bus: FakeBus) {}
  postMessage(message: TabChannelMessage): void {
    for (const other of this.bus.ends) {
      if (other !== this) {
        other.onmessage?.({ data: message });
      }
    }
  }
  close(): void {
    this.closed = true;
  }
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function makeTab(id: string, locks: LockManagerLike | undefined, bus: FakeBus | undefined, log: TabOwnershipCommand[] = []) {
  return new TabOwnershipDriver({
    state: createTabOwnershipState(id, { handoffFadeMs: 300 }),
    locks,
    channel: bus?.end(),
    lockName: "euno-playback",
    onCommand: (c) => log.push(c),
  });
}

describe("core/playback/tabOwnershipDriver", () => {
  it("the tab that claims last takes over: the old tab fades out, the new one fades in", async () => {
    const locks = new FakeLocks();
    const bus = new FakeBus();
    const logA: TabOwnershipCommand[] = [];
    const logB: TabOwnershipCommand[] = [];
    const a = makeTab("a", locks, bus, logA);
    const b = makeTab("b", locks, bus, logB);
    a.send({ type: "claim" });
    await flush();
    expect(a.state.role).toBe("leader");
    expect(logA).toEqual([{ type: "start_playback_fade_in", fadeMs: 0 }]);
    expect(b.state.ownerTabId).toBe("a");

    b.send({ type: "claim" });
    await flush();
    expect(b.state.role).toBe("leader");
    expect(a.state.role).toBe("yielding");
    expect(logB).toContainEqual({ type: "start_playback_fade_in", fadeMs: 300 });
    expect(logA).toContainEqual({ type: "fade_out_and_pause", fadeMs: 300, newOwnerTabId: "b" });
    a.send({ type: "fade_done" });
    expect(a.state.role).toBe("follower");
    expect(logA.at(-1)).toEqual({ type: "pause_playback_immediate" });
  });

  it("without BroadcastChannel the old owner still yields when the lock is stolen", async () => {
    const locks = new FakeLocks();
    const logA: TabOwnershipCommand[] = [];
    const a = makeTab("a", locks, undefined, logA);
    const b = makeTab("b", locks, undefined);
    a.send({ type: "claim" });
    await flush();
    b.send({ type: "claim" });
    await flush();
    expect(a.state.role).toBe("yielding");
    expect(b.state.role).toBe("leader");
  });

  it("release gives the lock up so another tab can take it without a steal", async () => {
    const locks = new FakeLocks();
    const bus = new FakeBus();
    const a = makeTab("a", locks, bus);
    a.send({ type: "claim" });
    await flush();
    a.send({ type: "release" });
    await flush();
    expect(a.state.role).toBe("follower");
    // The ended request is not an error and changes nothing.
    expect(a.state.ownerTabId).toBeNull();
  });

  it("without Web Locks, or when the request fails, the tab plays on its own", async () => {
    const log: TabOwnershipCommand[] = [];
    const none = makeTab("a", undefined, undefined, log);
    expect(none.state.role).toBe("standalone");
    none.send({ type: "claim" });
    expect(log).toEqual([{ type: "start_playback_fade_in", fadeMs: 0 }]);

    const thrower = new FakeLocks();
    thrower.throwSync = true;
    const logT: TabOwnershipCommand[] = [];
    const t = makeTab("t", thrower, undefined, logT);
    t.send({ type: "claim" });
    expect(t.state.role).toBe("standalone");
    expect(logT).toEqual([{ type: "start_playback_fade_in", fadeMs: 0 }]);

    const failing = new FakeLocks();
    failing.failWith = new Error("denied");
    const logF: TabOwnershipCommand[] = [];
    const f = makeTab("f", failing, undefined, logF);
    f.send({ type: "claim" });
    await flush();
    expect(f.state.role).toBe("standalone");
    expect(logF).toEqual([{ type: "start_playback_fade_in", fadeMs: 0 }]);
  });

  it("ignores messages that are not claim messages, and events after close", async () => {
    const locks = new FakeLocks();
    const bus = new FakeBus();
    const a = makeTab("a", locks, bus);
    const noise = bus.end();
    for (const data of [null, "x", 5, { type: "other", tabId: "z" }, { type: "tab_claim", tabId: 7 }]) {
      a["options"].channel?.onmessage?.({ data });
    }
    expect(a.state.ownerTabId).toBeNull();
    noise.postMessage({ type: "tab_claim", tabId: "z" });
    expect(a.state.ownerTabId).toBe("z");
    a.close();
    expect(a.state.role).toBe("follower");
    a.send({ type: "claim" });
    expect(a.state.role).toBe("follower");
  });

  it("a tab closed while its lock request waits never takes the lock", async () => {
    const locks = new FakeLocks();
    const a = makeTab("a", locks, undefined);
    const b = makeTab("b", locks, undefined);
    a.send({ type: "claim" });
    await flush();
    b.send({ type: "claim" });
    b.close();
    await flush();
    expect(b.state.role).toBe("follower");
  });

  it("property: after any run of claims and releases by several tabs, at most one tab may make a steady sound, and it is the last claimant", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 2 }), fc.constantFrom("claim", "release", "fade_done")), { minLength: 1, maxLength: 25 }),
        async (steps) => {
          const locks = new FakeLocks();
          const bus = new FakeBus();
          const tabs = [0, 1, 2].map((i) => makeTab(`t${i}`, locks, bus));
          let lastClaimant: number | null = null;
          for (const [i, what] of steps) {
            const tab = tabs[i];
            if (tab === undefined) {
              continue;
            }
            tab.send({ type: what });
            if (what === "claim") {
              lastClaimant = i;
            } else if (what === "release" && lastClaimant === i) {
              lastClaimant = null;
            }
            await flush();
          }
          // Let every fade finish.
          for (const tab of tabs) {
            tab.send({ type: "fade_done" });
          }
          const leaders = tabs.filter((t) => t.state.role === "leader");
          expect(leaders.length).toBeLessThanOrEqual(1);
          expect(tabs.filter((t) => mayPlay(t.state)).length).toBeLessThanOrEqual(1);
          if (lastClaimant !== null) {
            expect(tabs[lastClaimant]?.state.role).toBe("leader");
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

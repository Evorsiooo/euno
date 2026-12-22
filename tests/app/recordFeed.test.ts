import { describe, expect, it } from "vitest";
import { createRecordFeed } from "../../app/features/studio/model/recordFeed";

const copyOf = () => ({ enabled: true, stopped: false, stop() { this.stopped = true; } });

function build(mixed: boolean) {
  let heard = false;
  const set: boolean[] = [];
  const own = {} as MediaStreamTrack;
  const copy = copyOf();
  const feed = createRecordFeed({ recordTrack: () => (mixed ? own : null), setHeard: (value) => set.push(value) }, () => heard);
  const microphone = { clone: () => copy } as unknown as MediaStreamTrack;
  return { feed, microphone, own, copy, set, hear: (value: boolean) => ((heard = value), feed.apply()) };
}

describe("what is recorded for a replay", () => {
  it("takes the speech only while listeners hear it", () => {
    const t = build(true);
    expect(t.feed.open(t.microphone)).toBe(t.own);
    t.hear(true);
    t.hear(false);
    expect(t.set).toEqual([false, true, false]);
  });

  it("without a mix, records a copy of the microphone, silent unless heard and not muted", () => {
    const t = build(false);
    expect(t.feed.open(t.microphone)).toBe(t.copy);
    expect(t.copy.enabled).toBe(false);
    t.hear(true);
    expect(t.copy.enabled).toBe(true);
    t.feed.setMuted(true);
    expect(t.copy.enabled).toBe(false);
    t.feed.setMuted(false);
    t.feed.close();
    expect(t.copy.stopped).toBe(true);
  });
});

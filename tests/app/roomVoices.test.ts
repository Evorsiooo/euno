import { describe, expect, it } from "vitest";
import { createRoomVoices } from "../../app/entities/voice/roomVoices";

const track = (id: string) => ({ id }) as MediaStreamTrack;

describe("room voices", () => {
  it("tells a watcher of voices before and after it started watching, and when each stops", () => {
    const voices = createRoomVoices();
    const seen: string[] = [];
    const stopA = voices.add(track("a"));
    voices.watch((heard) => {
      seen.push(`in ${heard.id}`);
      return () => void seen.push(`out ${heard.id}`);
    });
    const stopB = voices.add(track("b"));
    stopA();
    stopB();
    stopB();
    expect(seen).toEqual(["in a", "in b", "out a", "out b"]);
  });
});

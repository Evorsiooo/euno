import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { createPublicFetch } from "../../hosts/node/publicFetch";

/** A connection that closes without ever giving a response or an error, as Node does on "101 Switching Protocols". */
vi.mock("node:https", () => ({
  request: () => {
    const request = new EventEmitter();
    return Object.assign(request, { end: () => queueMicrotask(() => request.emit("close")) });
  },
}));

describe("calling an address on the Node host", () => {
  it("fails rather than waits for ever when the connection only closes", async () => {
    await expect(createPublicFetch()("https://example.com/", {})).rejects.toThrow("no answer");
  });
});

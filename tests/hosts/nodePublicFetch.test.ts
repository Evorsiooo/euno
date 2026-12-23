import { describe, expect, it } from "vitest";
import { createPublicFetch, guardedLookup, type Resolve } from "../../hosts/node/publicFetch";

const answering = (...addresses: readonly string[]): Resolve => (_host, done) => done(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));

const looked = (resolve: Resolve, all: boolean) =>
  new Promise<unknown>((done, fail) => {
    guardedLookup(resolve)("example.com", { all }, (error, address) => (error ? fail(error) : done(address)));
  });

describe("calling an address a person typed, on the Node host", () => {
  it("connects only when every looked-up address is public", async () => {
    await expect(looked(answering("93.184.216.34"), false)).resolves.toBe("93.184.216.34");
    await expect(looked(answering("2606:2800:220:1::1", "93.184.216.34"), true)).resolves.toHaveLength(2);
    for (const inside of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1"]) {
      await expect(looked(answering(inside), false)).rejects.toThrow("address not allowed");
      await expect(looked(answering("93.184.216.34", inside), true)).rejects.toThrow("address not allowed");
    }
    await expect(looked(answering(), false)).rejects.toThrow("address not allowed");
  });

  it("refuses a public name that points at this machine, a private address and plain http", async () => {
    const call = createPublicFetch(answering("127.0.0.1"));
    await expect(call("https://sneaky.example.com/hook", { method: "POST", body: "{}" })).rejects.toThrow("address not allowed");
    await expect(call("https://127.0.0.1/", {})).rejects.toThrow("address not allowed");
    await expect(call("https://[::1]/", {})).rejects.toThrow("address not allowed");
    await expect(call("http://example.com/", {})).rejects.toThrow("address not allowed");
  });
});

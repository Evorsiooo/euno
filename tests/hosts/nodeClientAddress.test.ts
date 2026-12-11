import { describe, expect, it } from "vitest";
import { visitorAddress } from "../../hosts/node/clientAddress";

const socket = { remoteAddress: "10.0.0.9" };

describe("Node host visitor address", () => {
  it("uses the connection when no proxy header is trusted, whatever the visitor sends", () => {
    const headers = new Headers({ "x-forwarded-for": "1.2.3.4", "x-euno-client-address": "6.6.6.6" });
    expect(visitorAddress(headers, socket, null)).toBe("10.0.0.9");
  });

  it("uses the first value of the trusted header, and falls back when it is missing or blank", () => {
    expect(visitorAddress(new Headers({ "fly-client-ip": " 1.2.3.4 , 5.6.7.8" }), socket, "fly-client-ip")).toBe("1.2.3.4");
    expect(visitorAddress(new Headers(), socket, "fly-client-ip")).toBe("10.0.0.9");
    expect(visitorAddress(new Headers({ "fly-client-ip": " " }), socket, "fly-client-ip")).toBe("10.0.0.9");
    expect(visitorAddress(new Headers(), {}, null)).toBe("");
    expect(visitorAddress(new Headers({ null: "9.9.9.9" }), socket, null)).toBe("10.0.0.9");
    expect(visitorAddress(new Headers({ "fly-client-ip": "" }), {}, "fly-client-ip")).toBe("");
  });
});

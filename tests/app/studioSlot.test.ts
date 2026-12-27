import { describe, expect, it } from "vitest";
import { readSlot } from "../../app/features/studio/model/slot";
import { endingSoon } from "../../app/features/studio/ui/slot-line";

const at = (time: string) => Date.parse(`2026-03-02T${time}:00Z`);
const body = { ok: true, anyTime: false, open: true, timeZone: "UTC", nowUtcMs: at("12:00"), warnMinutes: 15, slot: { title: "Noon", startUtcMs: at("12:00"), endUtcMs: at("13:00"), opensAtUtcMs: at("11:45"), closesAtUtcMs: at("13:15") } };

describe("the DJ's slot", () => {
  it("is not shown to an admin, or when the answer cannot be read", () => {
    expect(readSlot({ ...body, anyTime: true }, 0)).toBeNull();
    expect(readSlot({}, 0)).toBeNull();
  });

  it("warns near the end, by the server's clock", () => {
    // The device is an hour behind the server.
    const slot = readSlot(body, at("11:00"));
    expect(endingSoon(slot, at("11:30"))).toBeNull();
    expect(endingSoon(slot, at("11:44"))).toBeNull();
    expect(endingSoon(slot, at("11:45"))).toBe("Your broadcast ends at 13:15.");
    expect(endingSoon(readSlot({ ...body, open: false }, at("11:00")), at("11:45"))).toBeNull();
  });
});

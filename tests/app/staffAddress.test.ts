import { describe, expect, it } from "vitest";
import { allRoutes } from "../../app/navigation/registry";
import { isStaffAddress } from "../../app/navigation/staffAddress";

describe("which addresses fetch the staff screens", () => {
  it("is every Studio and Admin page, and no public one", () => {
    for (const route of allRoutes()) {
      if (route.kind !== "page") continue;
      expect([route.entry.path, isStaffAddress(route.entry.path)]).toEqual([route.entry.path, route.shell !== "public"]);
    }
  });

  it("is not fooled by an address that only starts alike", () => {
    expect(["/administrator", "/studios", "/replays", "/"].filter(isStaffAddress)).toEqual([]);
  });
});

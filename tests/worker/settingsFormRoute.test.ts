import { describe, expect, it } from "vitest";
import { parseFields, toBody, toForm } from "../../app/entities/settings/fields";
import { labelOf } from "../../app/features/advanced-settings/model/words";
import { SETTINGS_GROUPS, SETTINGS_GROUP_KEYS, type SettingsGroupKey } from "../../platform/settings";
import { adminCookie, build, cookieOf, PASSWORD } from "./support/uploadRig";

type Answer = { groups: { key: SettingsGroupKey; fields: Record<string, unknown>; defaults: unknown }[] };

async function read(): Promise<Answer["groups"]> {
  const t = build();
  const res = await t.call("GET", "/api/admin/settings-form", await adminCookie(t));
  return (await res.json<Answer>()).groups;
}

describe("the settings form description", () => {
  it("is for admins only", async () => {
    const t = build();
    expect((await t.call("GET", "/api/admin/settings-form", undefined)).status).toBe(401);
    const admin = await adminCookie(t);
    await t.call("POST", "/api/admin/users", admin, { username: "deejay", password: PASSWORD, role: "dj" });
    const dj = cookieOf(await t.call("POST", "/api/auth/sign-in", undefined, { username: "deejay", password: PASSWORD }));
    expect((await t.call("GET", "/api/admin/settings-form", dj)).status).toBe(403);
  });

  it("draws every group without a page of its own, so that saving the untouched form keeps the values", async () => {
    const groups = await read();
    expect(groups.map((group) => group.key)).toEqual(SETTINGS_GROUP_KEYS);
    for (const group of groups.filter((candidate) => candidate.key !== "homepage" && candidate.key !== "appearance")) {
      const fields = parseFields(group.fields);
      expect(fields.map((field) => field.name), group.key).toEqual(Object.keys(group.fields));
      const values = SETTINGS_GROUPS[group.key].defaults;
      const { body, bad } = toBody(fields, toForm(fields, values), values);
      expect(bad, group.key).toEqual([]);
      expect(SETTINGS_GROUPS[group.key].schema.parse(body), group.key).toEqual(values);
    }
  });

  it("names a number box that cannot be read", () => {
    const fields = parseFields({ padCount: { type: "integer", minimum: 0, maximum: 32 } });
    expect(toBody(fields, { padCount: "eight" }, {}).bad).toEqual(["padCount"]);
    expect(toBody(fields, { padCount: "" }, {}).bad).toEqual(["padCount"]);
  });

  it("spells out names with their unit", () => {
    expect(labelOf("preloadLeadMs")).toBe("Preload lead (ms)");
    expect(labelOf("admin.users.read")).toBe("Admin users read");
  });
});

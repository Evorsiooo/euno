import { describe, expect, it } from "vitest";
import { auditPageFromAnswer, auditPath, rangeIsBackwards, sentenceOf, NO_FILTER } from "../../app/features/audit/model/auditApi";

describe("audit log requests and answers", () => {
  it("asks for nothing extra when there is no filter", () => {
    expect(auditPath(NO_FILTER, null)).toBe("/api/admin/audit");
  });

  it("includes the whole end day by asking up to the start of the next one", () => {
    const path = auditPath({ fromDay: "2026-03-05", toDay: "2026-03-05", person: " ann " }, "12.3");
    const q = new URL(path, "https://x.test").searchParams;
    expect(q.get("from")).toBe(String(new Date(2026, 2, 5).getTime()));
    expect(q.get("to")).toBe(String(new Date(2026, 2, 6).getTime()));
    expect(q.get("actor")).toBe("ann");
    expect(q.get("before")).toBe("12.3");
  });

  it("ignores text that is not a day", () => {
    expect(auditPath({ fromDay: "yesterday", toDay: "2026-13-45x", person: "  " }, null)).toBe("/api/admin/audit");
  });

  it("treats a day that rolls over or lies before 1970 as no day, and lowercases the name", () => {
    expect(auditPath({ fromDay: "2026-02-31", toDay: "2026-13-45", person: "" }, null)).toBe("/api/admin/audit");
    expect(auditPath({ fromDay: "1969-05-05", toDay: "0050-01-01", person: "" }, null)).toBe("/api/admin/audit");
    expect(new URL(auditPath({ ...NO_FILTER, person: "Anna" }, null), "https://x.test").searchParams.get("actor")).toBe("anna");
    expect(auditPath({ fromDay: "2028-02-29", toDay: "", person: "" }, null)).toContain("from=");
  });

  it("knows a backwards range, and treats an open end as fine", () => {
    expect(rangeIsBackwards({ fromDay: "2026-03-06", toDay: "2026-03-05", person: "" })).toBe(true);
    expect(rangeIsBackwards({ fromDay: "2026-03-05", toDay: "2026-03-05", person: "" })).toBe(false);
    expect(rangeIsBackwards({ fromDay: "2026-03-06", toDay: "", person: "" })).toBe(false);
  });

  it("writes a plain sentence for each kind, and a general one for an unknown kind", () => {
    expect(sentenceOf({ action: "account.create", target: "anna" })).toBe("Created the account anna");
    expect(sentenceOf({ action: "settings.save", target: "voice" })).toBe("Saved the voice settings");
    expect(sentenceOf({ action: "usage.save", target: null })).toBe("Saved the usage limits");
    expect(sentenceOf({ action: "picture.set", target: "track_cover:abc" })).toBe("Changed a track's cover art");
    expect(sentenceOf({ action: "picture.remove", target: "station_logo:station" })).toBe("Removed the station logo");
    expect(sentenceOf({ action: "picture.set", target: null })).toBe("Changed a picture");
    expect(sentenceOf({ action: "future.thing", target: "secret-looking" })).toBe("Changed something");
  });

  it("reads a page, marks AI entries, and refuses an answer of another shape", () => {
    const page = auditPageFromAnswer({ entries: [{ atUtcMs: 5, actor: "a", actorKind: "ai", action: "usage.save", target: null }], next: "5.1" });
    expect(page).toEqual({ rows: [{ atUtcMs: 5, actor: "a", byAi: true, action: "usage.save", target: null }], next: "5.1" });
    expect(auditPageFromAnswer({ entries: "no", next: null })).toBeNull();
    expect(auditPageFromAnswer({ entries: [{ atUtcMs: "5", actor: "a", action: "x", target: null }], next: null })).toBeNull();
    expect(auditPageFromAnswer({ entries: [], next: 3 })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { homeFor, outcomeOf } from "../../app/features/auth/model/authRequest";
import { failureMessage } from "../../app/features/auth/model/messages";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("auth answers", () => {
  it("reads the role of a signed-in person", async () => {
    expect(await outcomeOf(json(200, { ok: true, user: { username: "a", role: "dj" } }))).toEqual({ kind: "ok", role: "dj" });
  });

  it("treats an unknown or missing role as no role", async () => {
    expect(await outcomeOf(json(200, { ok: true, user: { username: "a", role: "root" } }))).toEqual({ kind: "ok", role: null });
    expect(await outcomeOf(json(200, { ok: true }))).toEqual({ kind: "ok", role: null });
    expect(await outcomeOf(new Response("not json", { status: 200 }))).toEqual({ kind: "ok", role: null });
  });

  it("maps every failure to one of four outcomes", async () => {
    expect(await outcomeOf(json(429, { ok: false }))).toEqual({ kind: "rate_limited" });
    expect(await outcomeOf(json(401, { ok: false, error: { code: "SIGN_IN_FAILED" } }))).toEqual({ kind: "refused" });
    expect(await outcomeOf(json(400, { ok: false, error: { code: "SETUP_FAILED" } }))).toEqual({ kind: "refused" });
    expect(await outcomeOf(json(400, { ok: false, error: { code: "INVALID_INPUT" } }))).toEqual({ kind: "invalid" });
    expect(await outcomeOf(json(503, { ok: false }))).toEqual({ kind: "unavailable" });
    expect(await outcomeOf(new Response("<html>", { status: 500 }))).toEqual({ kind: "unavailable" });
  });

  it("sends each role to its own shell", () => {
    expect(homeFor("admin")).toBe("/admin");
    expect(homeFor("dj")).toBe("/studio");
    expect(homeFor("listener")).toBe("/");
    expect(homeFor(null)).toBe("/");
  });

  it("never shows words that reveal how the server works", () => {
    for (const screen of ["sign-in", "reset", "setup"] as const) {
      for (const kind of ["refused", "invalid", "rate_limited", "unavailable"] as const) {
        const text = failureMessage(screen, { kind });
        expect(text).not.toMatch(/database|server|token|session|hash|code \d|error code|exception|stack/i);
      }
    }
    expect(failureMessage("sign-in", { kind: "refused" })).toBe(failureMessage("sign-in", { kind: "invalid" }));
  });
});

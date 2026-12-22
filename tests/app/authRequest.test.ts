import { describe, expect, it } from "vitest";
import { changePasswordMessage, changePasswordOutcome } from "../../app/features/account/model/changePassword";
import { stateFromAnswer } from "../../app/features/account/model/sessionStore";
import { homeFor, shellsFor } from "../../app/entities/session/roles";
import { outcomeOf } from "../../app/features/auth/model/authRequest";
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

  it("keeps the reference number of a server failure, and only one that looks like it", async () => {
    const failed = (ref: string) => outcomeOf(new Response("{}", { status: 500, headers: { "x-request-id": ref } }));
    expect(await failed("9a1de9d8")).toEqual({ kind: "unavailable", ref: "9a1de9d8" });
    expect(await failed("<script>")).toEqual({ kind: "unavailable" });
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

describe("session and change-password answers", () => {
  it("reads the session answer, including a person signed in from another site (no name)", () => {
    expect(stateFromAnswer(200, { ok: true, user: { username: "anna", role: "dj" } })).toEqual({ status: "signed-in", username: "anna", role: "dj" });
    expect(stateFromAnswer(200, { ok: true, user: { username: null, role: "admin" } })).toEqual({ status: "signed-in", username: null, role: "admin" });
    expect(stateFromAnswer(401, {})).toEqual({ status: "signed-out" });
    expect(stateFromAnswer(503, {})).toEqual({ status: "unavailable" });
    expect(stateFromAnswer(200, { user: { username: "a", role: "root" } })).toEqual({ status: "unavailable" });
    expect(stateFromAnswer(200, null)).toEqual({ status: "unavailable" });
  });

  it("maps change-password answers", async () => {
    expect(await changePasswordOutcome(json(200, { ok: true }))).toBe("done");
    expect(await changePasswordOutcome(json(429, {}))).toBe("rate_limited");
    expect(await changePasswordOutcome(json(401, {}))).toBe("refused");
    expect(await changePasswordOutcome(json(400, { error: { code: "CHANGE_FAILED" } }))).toBe("refused");
    expect(await changePasswordOutcome(json(400, { error: { code: "INVALID_INPUT" } }))).toBe("invalid");
    expect(await changePasswordOutcome(json(500, {}))).toBe("unavailable");
  });

  it("lists the shells a role may open", () => {
    expect(shellsFor("listener").map((s) => s.path)).toEqual(["/"]);
    expect(shellsFor("dj").map((s) => s.path)).toEqual(["/", "/studio"]);
    expect(shellsFor("admin").map((s) => s.path)).toEqual(["/", "/studio", "/admin"]);
  });

  it("states the length rule only when it is known, and never reveals more", () => {
    expect(changePasswordMessage("invalid", 12)).toBe("The new password needs at least 12 characters.");
    expect(changePasswordMessage("invalid", null)).toBe("Check the new password. It may be too short.");
  });
});

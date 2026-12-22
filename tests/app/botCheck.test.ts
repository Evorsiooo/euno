import { describe, expect, it, vi } from "vitest";
import { withBotCheck } from "../../app/entities/bot-check/botCheck";

const asked = () => Response.json({ ok: false, error: { code: "BOT_CHECK", message: "Request failed." }, siteKey: "public-key" }, { status: 403 });

describe("sending with the bot check", () => {
  it("sends once when the station does not ask", async () => {
    const send = vi.fn(() => Promise.resolve(Response.json({ ok: true })));
    const run = vi.fn(() => Promise.resolve("answer"));
    expect((await withBotCheck(send, new AbortController().signal, run)).status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the check and sends again with the answer, once", async () => {
    const send = vi.fn().mockResolvedValueOnce(asked()).mockResolvedValueOnce(asked());
    const run = vi.fn(() => Promise.resolve("answer"));
    expect((await withBotCheck(send, new AbortController().signal, run)).status).toBe(403);
    expect(run).toHaveBeenCalledWith("public-key", expect.anything());
    expect(send.mock.calls).toEqual([[{}], [{ "x-bot-check": "answer" }]]);
  });

  it("leaves another refusal alone", async () => {
    const send = vi.fn(() => Promise.resolve(Response.json({ ok: false, error: { code: "FORBIDDEN" } }, { status: 403 })));
    await withBotCheck(send, new AbortController().signal, () => Promise.reject(new Error("unused")));
    expect(send).toHaveBeenCalledOnce();
  });
});

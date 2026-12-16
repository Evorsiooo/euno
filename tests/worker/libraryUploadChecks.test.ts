import { describe, expect, it } from "vitest";
import { audioObjectKey } from "../../core";
import { MP3, NOT_AUDIO, NO_CUES, adminCookie, build, count, finish, hashOf, meta, send, start } from "./support/uploadRig";

describe("Library upload checks", () => {
  it("refuses a file that is not what it claimed and never makes a track of it: wrong start bytes, wrong size", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [fake, small] = await start(t, admin, [
      { hash: hashOf(10), bytes: NOT_AUDIO.length, kind: "mp3" },
      { hash: hashOf(11), bytes: 100, kind: "mp3" },
    ]);
    await send(t, fake!, NOT_AUDIO);
    await send(t, small!, MP3);
    const done = await finish(t, admin, [meta(fake!.uploadId!), meta(small!.uploadId!)]);
    expect(done.map((d) => [d.status, d.reason])).toEqual([
      ["failed", "format"],
      ["failed", "size"],
    ]);
    // The bytes stay with their reservation until it expires, so the clean-up sweep still finds them. The upload link
    // cannot write again meanwhile: the key is taken.
    expect(await t.storage.head("main", audioObjectKey(hashOf(10), "mp3"))).not.toBeNull();
    expect(await count(t, "pending_uploads")).toBe(2);
    await expect(t.storage.putFromPresignedUrl(fake!.uploadUrl ?? "", NOT_AUDIO, fake!.contentType ?? "")).rejects.toThrow();
    expect(await count(t, "stored_objects")).toBe(0);
    expect((await finish(t, admin, [meta(fake!.uploadId!)]))[0]?.reason).toBe("format");
    expect(await count(t, "tracks")).toBe(0);
    // An m4a start with mp3 bytes is a format failure too.
    const [wrong] = await start(t, admin, [{ hash: hashOf(12), bytes: MP3.length, kind: "m4a" }]);
    await send(t, wrong!, MP3);
    expect((await finish(t, admin, [meta(wrong!.uploadId!)]))[0]?.reason).toBe("format");
  });

  it("keeps the reservation when the bytes have not arrived yet or the details are wrong, so the file can be retried", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [file] = await start(t, admin, [{ hash: hashOf(13), bytes: MP3.length, kind: "mp3" }]);
    expect((await finish(t, admin, [meta(file!.uploadId!)]))[0]?.reason).toBe("missing");
    await send(t, file!, MP3);
    for (const bad of [
      { title: "  " },
      { durationMs: 0 },
      { durationMs: 20_000_000 },
      { bpm: 1000 },
      { energy: 2 },
      { camelotKey: "13A" },
      { integratedLufs: 5 },
      { cues: { ...NO_CUES, endMs: 999_999_999 } },
      { artist: "x".repeat(201) },
    ]) {
      expect((await finish(t, admin, [meta(file!.uploadId!, bad)]))[0]?.reason).toBe("invalid");
    }
    expect(await count(t, "pending_uploads")).toBe(1);
    expect((await finish(t, admin, [meta(file!.uploadId!)]))[0]?.status).toBe("added");
  });

  it("does not let one person finish another's upload, or an unknown one", async () => {
    const t = build();
    const admin = await adminCookie(t);
    const [file] = await start(t, admin, [{ hash: hashOf(14), bytes: MP3.length, kind: "mp3" }]);
    await send(t, file!, MP3);
    await t.db.execute("UPDATE pending_uploads SET created_by_user_id = 'someone-else'");
    const done = await finish(t, admin, [meta(file!.uploadId!), meta("11111111-1111-1111-1111-111111111111")]);
    expect(done.map((d) => d.reason)).toEqual(["not_found", "not_found"]);
    expect(await count(t, "tracks")).toBe(0);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadApi } from "../../app/features/library-upload/model/uploadApi";

const signal = new AbortController().signal;
const answer = (body: unknown, ok = true) => vi.stubGlobal("fetch", vi.fn(async () => ({ ok, json: async () => body })));
afterEach(() => vi.unstubAllGlobals());

const H = "a".repeat(64);
const files = [{ hash: H, bytes: 1, kind: "mp3" as const }];

describe("upload requests", () => {
  it("reads the three kinds of start answer", async () => {
    answer({ ok: true, files: [{ hash: H, status: "exists" }, { hash: H, status: "refused", reason: "busy" }, { hash: H, status: "upload", uploadId: "u", uploadUrl: "https://b/x", contentType: "audio/mpeg" }] });
    expect(await uploadApi.start(files, signal, 60)).toEqual([
      { hash: H, status: "exists" },
      { hash: H, status: "refused", reason: "busy" },
      { hash: H, status: "upload", uploadId: "u", uploadUrl: "https://b/x", contentType: "audio/mpeg" },
    ]);
  });
  it("sends the body the server expects", async () => {
    answer({ files: [] });
    await uploadApi.start(files, signal, 60);
    const call = vi.mocked(fetch).mock.calls[0];
    expect(call?.[0]).toBe("/api/admin/library/upload/start");
    expect(JSON.parse((call?.[1] as { body: string }).body)).toEqual({ files });
  });
  it("gives null for a failed request, a wrong shape, a non-list or one bad item", async () => {
    answer({}, false);
    expect(await uploadApi.start(files, signal, 60)).toBeNull();
    answer({ files: "nope" });
    expect(await uploadApi.start(files, signal, 60)).toBeNull();
    answer({ files: [{ hash: H, status: "upload" }] });
    expect(await uploadApi.start(files, signal, 60)).toBeNull();
    answer({ items: [{ uploadId: "u", status: "added", trackId: "t" }, { status: "added" }] });
    expect(await uploadApi.finish([], signal, 60)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    expect(await uploadApi.finish([], signal, 60)).toBeNull();
  });
  it("reads finish answers", async () => {
    answer({ items: [{ uploadId: "u", status: "added", trackId: "t" }, { uploadId: "v", status: "failed", reason: "invalid" }] });
    expect(await uploadApi.finish([], signal, 60)).toEqual([
      { uploadId: "u", status: "added", trackId: "t" },
      { uploadId: "v", status: "failed", reason: "invalid" },
    ]);
  });
});

describe("request time limit", () => {
  it("counts a request that takes longer than the limit as failed, but a cancel still rejects", async () => {
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))))));
    // Older phone browsers have neither of these: the limit must not need them.
    vi.stubGlobal("AbortSignal", Object.assign(function Fake() {}, { prototype: AbortSignal.prototype }));
    expect(await uploadApi.start(files, signal, 0.05)).toBeNull();
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("x", "AbortError"))))));
    const controller = new AbortController();
    const pending = uploadApi.start(files, controller.signal, 30);
    controller.abort();
    await expect(pending).rejects.toBeDefined();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { putBytes } from "../../app/features/library-upload/model/uploadApi";
import { setPicture } from "../../app/entities/picture/picture";
import { createSigV4PresignedPut } from "../../platform/adapters/cloudflare/sigV4";

/** The headers a browser must send with a write-once upload link: those signed into it, less the two it sets itself. */
async function signedHeaders(): Promise<string[]> {
  const config = { endpointUrl: "https://s3.example.test", bucketName: "b", region: "auto", accessKeyId: "id", secretAccessKey: "secret" };
  const url = await createSigV4PresignedPut({ config, key: "k", contentType: "audio/mpeg", contentLength: 3, expiresInSeconds: 60, ifNoneMatchStar: true, nowUtcMs: 0 });
  return (new URL(url).searchParams.get("X-Amz-SignedHeaders") ?? "").split(";").filter((name) => name !== "host" && name !== "content-length").sort();
}

vi.mock("../../app/entities/picture/prepare", () => ({ preparePicture: async () => ({ blob: new Blob(["abc"]), contentType: "audio/mpeg", hash: "a".repeat(64) }) }));
vi.mock("../../app/entities/http/send", () => ({
  send: async (method: string, path: string) => {
    if (method === "GET") return { status: 200, body: { settings: { images: { maxUploadBytes: 9, maxDimensionPx: 9, qualityPercent: 9 } } } };
    return { status: 200, body: path.endsWith("/start") ? { status: "upload", uploadId: "u", uploadUrl: "https://s3.example.test/b/k" } : {} };
  },
}));

afterEach(() => void vi.unstubAllGlobals());

describe("the upload PUT", () => {
  it.each([200, 412])("sends the signed headers and accepts %i", async (status) => {
    const sent: string[] = [];
    class Request {
      status = status;
      upload: { onprogress?: unknown } = {};
      onload?: () => void;
      open(): void {}
      abort(): void {}
      setRequestHeader(name: string): void {
        sent.push(name);
      }
      send(): void {
        this.onload?.();
      }
    }
    vi.stubGlobal("XMLHttpRequest", Request);
    await expect(putBytes("https://s3.example.test/b/k", new Blob(["abc"]), "audio/mpeg", new AbortController().signal, () => {}, 5)).resolves.toBe(true);
    expect(sent.sort()).toEqual(await signedHeaders());
  });
});

describe("the picture PUT", () => {
  it("sends the signed headers", async () => {
    let sent: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sent = Object.keys(init.headers as Record<string, string>).sort();
      return new Response(null, { status: 200 });
    });
    await expect(setPicture("show", "s1", new Blob(["x"]), new AbortController().signal)).resolves.toBe("done");
    expect(sent).toEqual(await signedHeaders());
  });
});

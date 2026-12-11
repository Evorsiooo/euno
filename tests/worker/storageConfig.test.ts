import { describe, expect, it } from "vitest";
import { ConfigError } from "../../worker/config";
import { parseS3Target } from "../../worker/storageConfig";

const ALL = {
  S3_ENDPOINT_URL: "https://s3.example.test",
  S3_REGION: "auto",
  S3_BUCKET: "media",
  S3_ACCESS_KEY_ID: "key",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_PUBLIC_BASE_URL: "https://cdn.example.test",
};

describe("S3 storage settings", () => {
  it("is off when nothing is set, and blank values count as not set", () => {
    expect(parseS3Target({})).toBeNull();
    expect(parseS3Target({ S3_BUCKET: "  " })).toBeNull();
  });

  it("builds one target with no cap unless one is set", () => {
    const target = parseS3Target(ALL);
    expect(target?.config).toMatchObject({ targetId: "primary", provider: "s3", priority: 0, enabled: true, softCapBytes: Number.MAX_SAFE_INTEGER });
    expect(target?.s3).toEqual({ endpointUrl: ALL.S3_ENDPOINT_URL, region: "auto", bucketName: "media", accessKeyId: "key", secretAccessKey: "secret" });
    expect(parseS3Target({ ...ALL, S3_SOFT_CAP_BYTES: "5000", S3_TARGET_ID: "b2" })?.config).toMatchObject({ softCapBytes: 5000, targetId: "b2" });
  });

  it("names every missing value when storage is partly set up", () => {
    expect(() => parseS3Target({ S3_BUCKET: "m", S3_REGION: "r" })).toThrow(
      "Storage is partly set up; also set: S3_ENDPOINT_URL, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PUBLIC_BASE_URL",
    );
  });

  it("rejects bad addresses and caps", () => {
    expect(() => parseS3Target({ ...ALL, S3_ENDPOINT_URL: "not a url" })).toThrow(ConfigError);
    expect(() => parseS3Target({ ...ALL, S3_PUBLIC_BASE_URL: "ftp://x" })).toThrow(ConfigError);
    expect(() => parseS3Target({ ...ALL, S3_ENDPOINT_URL: "ftp://s3.example.test" })).toThrow("S3_ENDPOINT_URL must start with http:// or https://");
    expect(() => parseS3Target({ ...ALL, S3_ENDPOINT_URL: "not a url" })).toThrow("S3_ENDPOINT_URL must be a web address");
    for (const bad of ["-1", "1.5", "abc", "99999999999999999999"]) {
      expect(() => parseS3Target({ ...ALL, S3_SOFT_CAP_BYTES: bad })).toThrow(ConfigError);
    }
  });
});

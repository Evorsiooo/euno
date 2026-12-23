import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/** What an upload link allows. All of it is signed, so changing any part breaks the link. */
export interface UploadGrant {
  readonly key: string;
  readonly contentType: string;
  /** The upload's exact length. */
  readonly bytes: number;
  readonly expiresAtUtcMs: number;
  /** Write-once: refused when the key already holds a file. */
  readonly once: boolean;
}

const INFO = "euno media link v1";

export interface LinkSigner {
  /** The link's query string. */
  query(grant: UploadGrant): string;
  /** The grant behind a query string for `key`, or `null` when it was not signed here or was changed. Expiry is the caller's check. */
  read(key: string, query: URLSearchParams): UploadGrant | null;
}

export function createLinkSigner(secret: string): LinkSigner {
  const hmacKey = Buffer.from(hkdfSync("sha256", secret, "", INFO, 32));
  const sign = (grant: UploadGrant): Buffer =>
    createHmac("sha256", hmacKey)
      .update(JSON.stringify(["PUT", grant.key, grant.contentType, grant.bytes, grant.expiresAtUtcMs, grant.once]))
      .digest();
  return {
    query: (grant) =>
      new URLSearchParams({
        type: grant.contentType,
        bytes: String(grant.bytes),
        expires: String(grant.expiresAtUtcMs),
        once: grant.once ? "1" : "0",
        signature: sign(grant).toString("base64url"),
      }).toString(),
    read(key, query) {
      const grant: UploadGrant = {
        key,
        contentType: query.get("type") ?? "",
        bytes: Number(query.get("bytes")),
        expiresAtUtcMs: Number(query.get("expires")),
        once: query.get("once") === "1",
      };
      const given = Buffer.from(query.get("signature") ?? "", "base64url");
      const expected = sign(grant);
      return given.length === expected.length && timingSafeEqual(given, expected) ? grant : null;
    },
  };
}

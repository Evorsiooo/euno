const textEncoder = new TextEncoder();

/** S3-compatible endpoint and credentials for WebCrypto SigV4 signing (zero AWS SDK). */
export interface S3SigV4Config {
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucketName: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}

/** Parameters required to generate a presigned SigV4 PUT upload URL. */
export interface SigV4PresignPutParams {
  readonly config: S3SigV4Config;
  readonly key: string;
  readonly contentType: string;
  readonly contentLength: number;
  readonly expiresInSeconds: number;
  readonly ifNoneMatchStar: boolean;
  readonly nowUtcMs: number;
}

/** Parameters for signing an S3 HTTP `HEAD`, `GET`, or `DELETE` request. */
export interface SigV4HeaderSignParams {
  readonly config: S3SigV4Config;
  readonly method: "HEAD" | "GET" | "DELETE";
  readonly key: string;
  readonly rangeHeader?: string;
  readonly nowUtcMs: number;
}

/** Validates and normalizes an object key, rejecting traversal and control bytes. */
export function sanitizeObjectKey(key: string): string {
  if (typeof key !== "string" || key.length === 0 || key.startsWith("/") || key.includes("\\")) {
    throw new Error("Invalid object key: must be a non-empty relative path");
  }
  for (let i = 0; i < key.length; i += 1) {
    if (key.charCodeAt(i) < 32) {
      throw new Error("Invalid object key: control characters are forbidden");
    }
  }
  const segments = key.split("/");
  if (segments.some((seg) => seg.length === 0 || seg === "." || seg === "..")) {
    throw new Error("Invalid object key: empty or traversal segments are forbidden");
  }
  return key;
}

/** RFC 3986 URI encoding required by AWS SigV4 canonicalization. */
export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/** Encodes a relative `/` path by applying RFC 3986 escaping per segment. */
export function encodeS3Path(path: string): string {
  return path
    .split("/")
    .map((segment) => encodeRfc3986(segment))
    .join("/");
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(value));
  return toHex(digest);
}

async function hmacSha256(keyBytes: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const normalizedKey = keyBytes instanceof Uint8Array ? new Uint8Array(keyBytes) : keyBytes;
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    normalizedKey,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, textEncoder.encode(message));
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(textEncoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, "s3");
  return hmacSha256(kService, "aws4_request");
}

function formatAmzTimestamps(nowUtcMs: number): { amzDate: string; dateStamp: string } {
  const iso = new Date(Math.trunc(nowUtcMs)).toISOString();
  const amzDate = `${iso.slice(0, 19).replace(/[-:]/g, "")}Z`;
  return { amzDate, dateStamp: amzDate.slice(0, 8) };
}

function buildCanonicalHeaders(headers: ReadonlyMap<string, string>): {
  canonicalHeaders: string;
  signedHeaders: string;
} {
  const names = [...headers.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const canonicalHeaders = names.map((name) => `${name}:${headers.get(name) ?? ""}\n`).join("");
  return { canonicalHeaders, signedHeaders: names.join(";") };
}

function buildCanonicalUri(endpoint: URL, bucketName: string, key: string): string {
  const basePath = endpoint.pathname.replace(/\/+$/, "");
  return `${basePath}/${encodeRfc3986(bucketName)}/${encodeS3Path(key)}`;
}

/** Validates S3 SigV4 target configuration fail-fast. */
export function validateS3Config(config: S3SigV4Config): void {
  const parsed = new URL(config.endpointUrl);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("S3 endpointUrl must use http or https");
  }
  if (
    config.region.trim().length === 0 ||
    config.bucketName.trim().length === 0 ||
    config.accessKeyId.trim().length === 0 ||
    config.secretAccessKey.trim().length === 0
  ) {
    throw new Error("S3SigV4Config fields region, bucketName, accessKeyId, and secretAccessKey must be non-empty");
  }
}

/**
 * Generates an AWS SigV4 presigned `PUT` URL using WebCrypto HMAC-SHA256,
 * binding `host`, `content-length`, `content-type`, and optional `if-none-match: *`.
 */
export async function createSigV4PresignedPut(params: SigV4PresignPutParams): Promise<string> {
  validateS3Config(params.config);
  const safeKey = sanitizeObjectKey(params.key);
  const endpoint = new URL(params.config.endpointUrl);
  const canonicalUri = buildCanonicalUri(endpoint, params.config.bucketName, safeKey);
  const { amzDate, dateStamp } = formatAmzTimestamps(params.nowUtcMs);
  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`;

  const signedHeaderMap = new Map<string, string>([
    ["content-length", String(Math.trunc(params.contentLength))],
    ["content-type", params.contentType.trim()],
    ["host", endpoint.host],
  ]);
  if (params.ifNoneMatchStar) {
    signedHeaderMap.set("if-none-match", "*");
  }
  const { canonicalHeaders, signedHeaders } = buildCanonicalHeaders(signedHeaderMap);

  const queryParams: readonly [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${params.config.accessKeyId}/${credentialScope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(Math.trunc(params.expiresInSeconds))],
    ["X-Amz-SignedHeaders", signedHeaders],
  ];
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");

  const canonicalRequest = [
    "PUT",
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = await deriveSigningKey(
    params.config.secretAccessKey,
    dateStamp,
    params.config.region,
  );
  const signature = toHex(await hmacSha256(signingKey, stringToSign));
  return `${endpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** Signs an S3 `HEAD`, `GET`, or `DELETE` request using Authorization-header SigV4. */
export async function signSigV4HeaderRequest(
  params: SigV4HeaderSignParams,
): Promise<{ readonly url: string; readonly headers: Record<string, string> }> {
  validateS3Config(params.config);
  const safeKey = sanitizeObjectKey(params.key);
  const endpoint = new URL(params.config.endpointUrl);
  const canonicalUri = buildCanonicalUri(endpoint, params.config.bucketName, safeKey);
  const { amzDate, dateStamp } = formatAmzTimestamps(params.nowUtcMs);
  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`;

  const signedHeaderMap = new Map<string, string>([
    ["host", endpoint.host],
    ["x-amz-content-sha256", "UNSIGNED-PAYLOAD"],
    ["x-amz-date", amzDate],
  ]);
  if (params.rangeHeader !== undefined) {
    signedHeaderMap.set("range", params.rangeHeader);
  }
  const { canonicalHeaders, signedHeaders } = buildCanonicalHeaders(signedHeaderMap);
  const canonicalRequest = [
    params.method,
    canonicalUri,
    "",
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const signingKey = await deriveSigningKey(
    params.config.secretAccessKey,
    dateStamp,
    params.config.region,
  );
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  const outHeaders: Record<string, string> = {
    "x-amz-content-sha256": "UNSIGNED-PAYLOAD",
    "x-amz-date": amzDate,
    authorization: `AWS4-HMAC-SHA256 Credential=${params.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
  if (params.rangeHeader !== undefined) {
    outHeaders.range = params.rangeHeader;
  }
  return { url: `${endpoint.origin}${canonicalUri}`, headers: outHeaders };
}

import type { BotGuard, BotGuardVerificationResult } from "../../contracts";
import { SERVER_GROUP } from "../../settings";

const DEFAULT_TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Configuration options for `TurnstileBotGuard`. */
export interface TurnstileBotGuardOptions {
  readonly secretKey: string;
  readonly verifyUrl?: string;
  /** Fixed timeout in ms when no `timeoutMsFn` is given (default: the `server` seed default). */
  readonly timeoutMs?: number;
  /** Admin setting (`server.turnstileTimeoutMs`), read on every check. */
  readonly timeoutMsFn?: () => Promise<number>;
  readonly expectedHostname?: string;
  readonly fetchFn?: typeof fetch;
}

interface TurnstileVerifyPayload {
  readonly success?: unknown;
  readonly hostname?: unknown;
  readonly "error-codes"?: unknown;
}

function extractFailureReason(payload: TurnstileVerifyPayload): string {
  const codes = payload["error-codes"];
  if (Array.isArray(codes) && codes.length > 0 && typeof codes[0] === "string") {
    return `Bot verification rejected (${codes[0]})`;
  }
  return "Bot verification failed";
}

async function parseTurnstilePayload(
  response: Response,
): Promise<TurnstileVerifyPayload | null> {
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    // A body that is not valid JSON counts as a failed check; the caller denies.
    return null;
  }
}

/**
 * Cloudflare Turnstile `siteverify` adapter implementing `BotGuard` (ADR 0004).
 *
 * Enforces explicit request timeouts and fails closed on empty tokens,
 * network/timeout errors, non-OK HTTP responses, or hostname mismatches.
 */
export class TurnstileBotGuard implements BotGuard {
  private readonly secretKey: string;
  private readonly verifyUrl: string;
  private readonly timeoutMsFn: () => Promise<number>;
  private readonly expectedHostname: string | null;
  private readonly fetchFn: typeof fetch;

  constructor(options: TurnstileBotGuardOptions) {
    if (typeof options.secretKey !== "string" || options.secretKey.trim().length === 0) {
      throw new Error("TurnstileBotGuard requires a non-empty secretKey");
    }
    const verifyUrl = options.verifyUrl ?? DEFAULT_TURNSTILE_VERIFY_URL;
    const parsedUrl = new URL(verifyUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error("TurnstileBotGuard verifyUrl must use http or https");
    }
    const timeoutMs = options.timeoutMs ?? SERVER_GROUP.defaults.turnstileTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError("TurnstileBotGuard timeoutMs must be a positive finite number");
    }
    this.secretKey = options.secretKey;
    this.verifyUrl = verifyUrl;
    this.timeoutMsFn = options.timeoutMsFn ?? (() => Promise.resolve(timeoutMs));
    this.expectedHostname = options.expectedHostname ?? null;
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  }

  /** Verifies a client Turnstile response token, failing closed on any verification error. */
  async verifyToken(
    token: string,
    ephemeralActorKey: string,
  ): Promise<BotGuardVerificationResult> {
    if (typeof token !== "string" || token.trim().length === 0) {
      return { verified: false, reason: "Missing bot verification token" };
    }
    if (typeof ephemeralActorKey !== "string" || ephemeralActorKey.trim().length === 0) {
      return { verified: false, reason: "Missing actor verification key" };
    }

    const response = await this.postSiteverify(token.trim());
    if (response === null) {
      return { verified: false, reason: "Bot verification service unavailable" };
    }
    if (!response.ok) {
      return { verified: false, reason: "Bot verification service error" };
    }

    const payload = await parseTurnstilePayload(response);
    if (payload === null) {
      return { verified: false, reason: "Invalid bot verification response" };
    }
    return this.evaluatePayload(payload);
  }

  private async postSiteverify(token: string): Promise<Response | null> {
    const body = new URLSearchParams({
      secret: this.secretKey,
      response: token,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), await this.timeoutMsFn());
    try {
      return await this.fetchFn(this.verifyUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: controller.signal,
      });
    } catch {
      // Network failure or timeout: treated as "could not verify" by the caller.
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private evaluatePayload(payload: TurnstileVerifyPayload): BotGuardVerificationResult {
    if (payload.success !== true) {
      return { verified: false, reason: extractFailureReason(payload) };
    }
    if (this.expectedHostname !== null && payload.hostname !== this.expectedHostname) {
      return { verified: false, reason: "Bot verification hostname mismatch" };
    }
    return { verified: true, reason: null };
  }
}

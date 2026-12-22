import type { BotGuard } from "../../platform/contracts";
import { jsonError } from "./routeSteps";

/** The request header that carries the browser's one-time answer to the check. */
export const BOT_CHECK_HEADER = "x-bot-check";

/** The check as it applies right now: the public key a browser needs, and the server-side verifier. */
export interface BotCheck {
  readonly siteKey: string;
  readonly guard: BotGuard;
}

/** One answer for "none sent" and "not accepted", carrying only the public key the browser needs to run the check. */
function refusal(siteKey: string): Response {
  return jsonError(403, "BOT_CHECK", "Request failed.", { "cache-control": "no-store" }, { siteKey });
}

/**
 * The two gates in front of a route's input: the rate limit and, on routes that ask for it, the bot check around it. A
 * request with no answer is turned away before it counts against the limit, because it is the browser's first try; an
 * answer is verified by the provider only after the limit allowed the request. Null when the request may go on.
 */
export async function throughGates(
  request: Request,
  bot: (() => Promise<BotCheck | null>) | undefined,
  rateLimit: () => Promise<Response | null>,
  actorKey: () => Promise<string>,
  needed: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<Response | null> {
  const check = (await bot?.()) ?? null;
  if (check === null || !(await needed())) return rateLimit();
  const sent = request.headers.get(BOT_CHECK_HEADER) ?? "";
  if (sent === "") return refusal(check.siteKey);
  const limited = await rateLimit();
  if (limited !== null) return limited;
  const result = await check.guard.verifyToken(sent, await actorKey());
  return result.verified ? null : refusal(check.siteKey);
}

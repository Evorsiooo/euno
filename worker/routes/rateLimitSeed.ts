import { RATE_LIMITS_GROUP } from "../../platform/settings";
import type { CoordinatorRateLimitPolicy } from "../http/defineRoute";

/** Every route scope that has a limit; each one is an entry of the admin `rateLimits` group. */
export type RateLimitScope = keyof typeof RATE_LIMITS_GROUP.defaults;

/**
 * The rate limit of one route. The numbers come from the admin `rateLimits` group's defaults, so
 * a route file never holds its own copy; the admin's saved value replaces them on every request.
 */
export function routeRateLimit(scope: RateLimitScope): CoordinatorRateLimitPolicy {
  return { mode: "coordinator", scope, ...RATE_LIMITS_GROUP.defaults[scope] };
}

import { defineGroup, flag, int } from "./fields";

/**
 * Password hashing (group 15). More rounds are stronger and slower. A host that
 * caps them (Cloudflare Workers allow at most 100,000) applies its own ceiling on top.
 */
export const SECURITY_GROUP = defineGroup(
  "security",
  "admin",
  {
    pbkdf2Iterations: int(100_000, 10_000, 10_000_000),
    /** Highest round count a stored hash may have. Lower than a stored hash's count locks that user out. */
    pbkdf2MaxAcceptedIterations: int(100_000, 10_000, 10_000_000),
    /** Longest wait per request to an outside sign-in provider, and how long a person may take at it. */
    externalSignInTimeoutSeconds: int(10, 1, 60),
    externalSignInAttemptSeconds: int(600, 60, 3_600),
    /** Asks for a bot check on public write routes. Does nothing until the host has the two keys. */
    botCheck: flag(false),
  },
  (v) => v.pbkdf2Iterations <= v.pbkdf2MaxAcceptedIterations,
);

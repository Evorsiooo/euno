/**
 * Optional anti-abuse bot guard contract (ADR 0002, ADR 0003). Cleanup is not a contract (ADR 0003, decision 6).
 */

export interface BotGuardVerificationResult {
  readonly verified: boolean;
  readonly reason: string | null;
}

export interface BotGuard {
  verifyToken(token: string, ephemeralActorKey: string): Promise<BotGuardVerificationResult>;
}

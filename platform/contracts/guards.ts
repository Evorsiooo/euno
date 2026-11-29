/**
 * Optional anti-abuse bot guard and scheduled cleanup contracts (ADR 0002, ADR 0003).
 */

export interface BotGuardVerificationResult {
  readonly verified: boolean;
  readonly reason: string | null;
}

export interface BotGuard {
  verifyToken(token: string, ephemeralActorKey: string): Promise<BotGuardVerificationResult>;
}

export interface CleanupSweepResult {
  readonly expiredUploadsSwept: number;
  readonly staleLeasesCleared: number;
}

export interface ScheduledCleanup {
  runSweep(nowUtcMs: number): Promise<CleanupSweepResult>;
}

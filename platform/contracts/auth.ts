/**
 * Authentication and cross-origin role sync contract (ADR 0003, ADR 0004).
 *
 * Zero coupling to external brand/platform identity schemas; supports built-in
 * station sessions alongside OIDC or signed cross-origin JWT handoffs.
 */

export type UserRole = "admin" | "dj" | "listener";

export interface SessionPrincipal {
  readonly userId: string;
  readonly role: UserRole;
  readonly allowedChannelIds: readonly string[];
  readonly issuedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
}

export interface AuthVerificationResult {
  readonly authenticated: boolean;
  readonly principal: SessionPrincipal | null;
}

export interface CrossOriginSsoClaim {
  readonly externalSubject: string;
  readonly role: UserRole;
  readonly allowedChannelIds: readonly string[];
  readonly issuedAtUtcMs: number;
  readonly expiresAtUtcMs: number;
}

export interface AuthProvider {
  verifyRequest(request: Request): Promise<AuthVerificationResult>;
  verifyCrossOriginToken?(token: string): Promise<CrossOriginSsoClaim | null>;
}

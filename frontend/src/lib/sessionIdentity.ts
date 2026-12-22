/**
 * Pure in-memory tracker separating per-request generation (`sessionVersion`)
 * from authenticated session identity (`sessionId`).
 *
 * Never derives session identifiers from JWT contents, never hashes tokens,
 * and never persists credentials or session metadata to browser storage.
 */

interface ActiveIdentity {
  userId: number;
  token: string;
}

export interface SessionIdentitySnapshot {
  sessionId: number;
  userId: number | null;
}

export class SessionIdentityTracker {
  private sessionId = 0;
  private active: ActiveIdentity | null = null;

  getCurrentSessionId(): number {
    return this.sessionId;
  }

  getSnapshot(): SessionIdentitySnapshot {
    return {
      sessionId: this.sessionId,
      userId: this.active ? this.active.userId : null,
    };
  }

  /**
   * Resolves a successful `/auth/me` verification.
   * Keeps `sessionId` stable when verifying the exact same active session
   * (e.g., tab-visibility revalidation, expiry-hint check, or outage recovery).
   * Advances `sessionId` on initial hydration, token replacement, account switch,
   * or re-authentication after invalidation.
   */
  resolveVerifiedSession(verifiedUserId: number, verifiedToken: string): number {
    if (
      this.active !== null &&
      this.active.userId === verifiedUserId &&
      this.active.token === verifiedToken
    ) {
      return this.sessionId;
    }
    this.sessionId += 1;
    this.active = { userId: verifiedUserId, token: verifiedToken };
    return this.sessionId;
  }

  /**
   * Starts a brand-new authenticated session (explicit login), advancing
   * `sessionId` even when the same user signs back in.
   */
  startNewSession(verifiedUserId: number, verifiedToken: string): number {
    this.sessionId += 1;
    this.active = { userId: verifiedUserId, token: verifiedToken };
    return this.sessionId;
  }

  /**
   * Invalidates the active session (sign-out, 401/403 rejection, malformed /auth/me).
   * Always advances `sessionId` and clears the tracked identity.
   */
  invalidateSession(): number {
    this.sessionId += 1;
    this.active = null;
    return this.sessionId;
  }

  /**
   * Preserves the tracked identity and `sessionId` during transient outages
   * (`unavailable`) so recovery of the exact same session keeps locks intact,
   * while recovery with a different user or token advances `sessionId`.
   */
  markUnavailable(): number {
    return this.sessionId;
  }
}

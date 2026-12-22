/**
 * Pure in-memory store for non-confidential admin mutation uncertainty metadata.
 *
 * Keyed by `userId` and scoped strictly to an opaque monotonic AuthContext
 * `sessionId`. Never stores drafts, question text, options, answer keys,
 * hidden test cases, or JWTs, and automatically prunes obsolete entries from
 * other accounts or superseded sessions without clearing the active session lock.
 *
 * Limitations: in-memory only — cleared on full page reload and not shared
 * across tabs/devices. This is a UX safeguard, not server-side idempotency.
 */

export interface AdminUncertaintyEntry {
  sessionId: number;
  kind: 'uncertain' | 'post_create_refresh';
  message: string;
  refreshedAfterLock: boolean;
  createdId: number | null;
}

export class SessionScopedUncertaintyStore<T extends { sessionId: number }> {
  private readonly entries = new Map<number, T>();

  read(userId: number | null, sessionId: number): T | null {
    this.prune(userId, sessionId);
    if (userId === null || !Number.isSafeInteger(userId) || userId <= 0) {
      return null;
    }
    const entry = this.entries.get(userId);
    if (!entry || entry.sessionId !== sessionId) {
      return null;
    }
    return entry;
  }

  set(userId: number | null, meta: T | null): void {
    if (userId === null || !Number.isSafeInteger(userId) || userId <= 0) {
      this.entries.clear();
      return;
    }
    if (!meta) {
      this.entries.delete(userId);
      return;
    }
    this.prune(userId, meta.sessionId);
    this.entries.set(userId, meta);
  }

  prune(activeUserId: number | null, activeSessionId: number): void {
    const hasValidUser =
      activeUserId !== null && Number.isSafeInteger(activeUserId) && activeUserId > 0;
    for (const [entryUserId, entry] of this.entries.entries()) {
      if (!hasValidUser || entryUserId !== activeUserId || entry.sessionId !== activeSessionId) {
        this.entries.delete(entryUserId);
      }
    }
  }

  size(): number {
    return this.entries.size;
  }
}

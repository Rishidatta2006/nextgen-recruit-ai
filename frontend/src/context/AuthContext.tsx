import React, { useCallback, useEffect, useRef, useState } from 'react';
import { jwtDecode } from 'jwt-decode';
import { AuthContext } from './authContextValue';
import {
  clearStoredToken,
  readStoredToken,
  setSessionVersionGetter,
  setUnauthorizedHandler,
  TOKEN_STORAGE_KEY,
  writeStoredToken,
} from '../services/api';
import { normalizeApiError } from '../services/apiErrors';
import { fetchMeRequest, loginRequest, registerRequest } from '../services/authService';
import { isVisualPreviewLocation } from '../lib/authRouting';
import { isPublicPortfolioDemoEnabled } from '../lib/demoMode';
import { SessionIdentityTracker } from '../lib/sessionIdentity';
import type {
  AuthStatus,
  AuthUser,
  LoginRequest,
  RegisterRequest,
  RegisterResponseData,
} from '../types/auth';

const MAX_TIMER_MS = 2_147_483_647;
const TAB_REVALIDATE_THROTTLE_MS = 30_000;

function readTokenExpHintMs(jwtToken: string): number | null {
  try {
    // Untrusted scheduling hint only — never used for authorization decisions.
    const decoded = jwtDecode<{ exp?: unknown }>(jwtToken);
    if (typeof decoded.exp === 'number' && Number.isFinite(decoded.exp)) {
      return decoded.exp * 1000;
    }
    return null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (isPublicPortfolioDemoEnabled() || isVisualPreviewLocation(window.location.pathname)) {
      return 'unauthenticated';
    }
    return readStoredToken() ? 'initializing' : 'unauthenticated';
  });
  const [previewInitSkipped, setPreviewInitSkipped] = useState<boolean>(
    () => isPublicPortfolioDemoEnabled() || isVisualPreviewLocation(window.location.pathname)
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<number>(0);

  const sessionVersionRef = useRef(0);
  const sessionIdentityRef = useRef(new SessionIdentityTracker());
  const activeTokenRef = useRef<string | null>(null);
  const expiryTimerRef = useRef<number | null>(null);
  const lastVerifiedAtRef = useRef<number>(0);
  const previewInitSkippedRef = useRef<boolean>(previewInitSkipped);

  useEffect(() => {
    previewInitSkippedRef.current = previewInitSkipped;
  }, [previewInitSkipped]);

  const clearExpiryTimer = useCallback(() => {
    if (expiryTimerRef.current !== null) {
      window.clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
  }, []);

  const clearSessionState = useCallback(
    (nextError: string | null = null) => {
      sessionVersionRef.current += 1;
      clearExpiryTimer();
      const cleared = clearStoredToken();
      activeTokenRef.current = null;
      lastVerifiedAtRef.current = 0;
      setToken(null);
      setUser(null);
      setSessionId(sessionIdentityRef.current.invalidateSession());
      setErrorMessage(
        cleared
          ? nextError
          : nextError ??
              'Signed out of this tab, but browser storage could not be cleared. Close this tab or clear site data to prevent restoration on refresh.'
      );
      setStatus('unauthenticated');
    },
    [clearExpiryTimer]
  );

  const verifyStoredSession = useCallback(
    async (candidateToken: string, options?: { showInitializing?: boolean }) => {
      const version = (sessionVersionRef.current += 1);
      clearExpiryTimer();
      activeTokenRef.current = candidateToken;
      if (options?.showInitializing) {
        setStatus('initializing');
      }
      setErrorMessage(null);

      try {
        const verifiedUser = await fetchMeRequest(candidateToken);
        if (sessionVersionRef.current !== version) return;
        lastVerifiedAtRef.current = Date.now();
        setSessionId(
          sessionIdentityRef.current.resolveVerifiedSession(verifiedUser.user_id, candidateToken)
        );
        setToken(candidateToken);
        setUser(verifiedUser);
        setStatus('authenticated');
        setErrorMessage(null);
      } catch (err) {
        if (sessionVersionRef.current !== version) return;
        const normalized = normalizeApiError(err, 'me');
        if (normalized.status === 401 || normalized.status === 403 || normalized.status === null && !normalized.isNetworkError) {
          // Rejected token, deleted account, unknown role, or malformed response -> fail closed.
          clearStoredToken();
          activeTokenRef.current = null;
          setSessionId(sessionIdentityRef.current.invalidateSession());
          setToken(null);
          setUser(null);
          setStatus('unauthenticated');
          setErrorMessage(normalized.message);
        } else {
          // Network outage, timeout, or 5xx -> keep stored token, never show protected content.
          sessionIdentityRef.current.markUnavailable();
          setToken(candidateToken);
          setUser(null);
          setStatus('unavailable');
          setErrorMessage(normalized.message);
        }
      }
    },
    [clearExpiryTimer]
  );

  // Schedule advisory token-expiry revalidation using exp claim hint only.
  useEffect(() => {
    clearExpiryTimer();
    if (status !== 'authenticated' || !token) return;
    const expMs = readTokenExpHintMs(token);
    if (expMs === null) return;

    const rawDelayMs = expMs - Date.now();
    // Avoid immediate revalidation loops if backend accepts a skewed/past exp.
    const recentlyVerified =
      lastVerifiedAtRef.current > 0 &&
      Date.now() - lastVerifiedAtRef.current < TAB_REVALIDATE_THROTTLE_MS;
    const boundedDelay =
      rawDelayMs <= 0
        ? recentlyVerified
          ? TAB_REVALIDATE_THROTTLE_MS
          : 0
        : Math.min(rawDelayMs, MAX_TIMER_MS);

    expiryTimerRef.current = window.setTimeout(() => {
      if (
        activeTokenRef.current === token &&
        !isVisualPreviewLocation(window.location.pathname)
      ) {
        void verifyStoredSession(token);
      }
    }, boundedDelay);

    return clearExpiryTimer;
  }, [clearExpiryTimer, status, token, verifyStoredSession]);

  // Initial session restoration (skipped in public demo or dev-only preview routes).
  useEffect(() => {
    if (isPublicPortfolioDemoEnabled() || isVisualPreviewLocation(window.location.pathname)) {
      return;
    }
    const stored = readStoredToken();
    if (!stored) {
      activeTokenRef.current = null;
      return;
    }
    const scheduledVersion = sessionVersionRef.current;
    const timerId = window.setTimeout(() => {
      if (sessionVersionRef.current !== scheduledVersion) return;
      if (readStoredToken() !== stored) return;
      if (isVisualPreviewLocation(window.location.pathname)) return;
      void verifyStoredSession(stored, { showInitializing: true });
    }, 0);
    return () => {
      // Cancel pending timer and invalidate in-flight verification on unmount / StrictMode remount.
      window.clearTimeout(timerId);
      sessionVersionRef.current += 1;
      clearExpiryTimer();
    };
  }, [clearExpiryTimer, verifyStoredSession]);

  // Register session-generation getter and centralized 401 handler matching
  // BOTH active token AND exact session generation.
  useEffect(() => {
    setSessionVersionGetter(() => sessionVersionRef.current);
    setUnauthorizedHandler((failedToken: string, failedSessionVersion: number | null) => {
      if (isPublicPortfolioDemoEnabled() || isVisualPreviewLocation(window.location.pathname)) return;
      if (
        activeTokenRef.current &&
        activeTokenRef.current === failedToken &&
        failedSessionVersion !== null &&
        failedSessionVersion === sessionVersionRef.current
      ) {
        clearSessionState('Your session has expired. Please sign in again.');
      }
    });
    return () => {
      setSessionVersionGetter(null);
      setUnauthorizedHandler(null);
    };
  }, [clearSessionState]);

  // Revalidate session when returning to an inactive tab (throttled; never
  // retries automatically while backend is in the unavailable state).
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) return;
      if (isVisualPreviewLocation(window.location.pathname)) return;
      if (status === 'unavailable' || status === 'initializing') return;
      const current = activeTokenRef.current;
      if (!current) return;
      if (Date.now() - lastVerifiedAtRef.current >= TAB_REVALIDATE_THROTTLE_MS) {
        void verifyStoredSession(current);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [status, verifyStoredSession]);

  // Cross-tab logout / token change sync (never triggered by preview routes).
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== TOKEN_STORAGE_KEY) return;
      if (isVisualPreviewLocation(window.location.pathname)) return;
      if (!event.newValue) {
        clearSessionState(null);
      } else if (event.newValue !== activeTokenRef.current) {
        void verifyStoredSession(event.newValue, { showInitializing: true });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [clearSessionState, verifyStoredSession]);

  const login = useCallback(
    async (credentials: LoginRequest): Promise<AuthUser> => {
      if (isPublicPortfolioDemoEnabled()) {
        throw new Error('Authentication is disabled in public portfolio demo mode.');
      }
      // Advance generation BEFORE calling POST /auth/login so an earlier slow
      // login or concurrent logout strictly invalidates stale completions.
      const version = (sessionVersionRef.current += 1);
      clearExpiryTimer();

      const loginData = await loginRequest(credentials);
      if (sessionVersionRef.current !== version) {
        throw new Error('Authentication session changed. Please sign in again.');
      }

      const persisted = writeStoredToken(loginData.access_token);
      if (!persisted) {
        clearStoredToken();
        activeTokenRef.current = null;
        setSessionId(sessionIdentityRef.current.invalidateSession());
        setToken(null);
        setUser(null);
        setStatus('unauthenticated');
        const storageMsg =
          'Browser storage is unavailable, so your session could not be saved safely.';
        setErrorMessage(storageMsg);
        throw new Error(storageMsg);
      }

      activeTokenRef.current = loginData.access_token;

      try {
        // Authoritative identity comes strictly from GET /auth/me.
        const verifiedUser = await fetchMeRequest(loginData.access_token);
        if (sessionVersionRef.current !== version) {
          throw new Error('Authentication session changed. Please sign in again.');
        }
        lastVerifiedAtRef.current = Date.now();
        setPreviewInitSkipped(false);
        setSessionId(
          sessionIdentityRef.current.startNewSession(verifiedUser.user_id, loginData.access_token)
        );
        setToken(loginData.access_token);
        setUser(verifiedUser);
        setErrorMessage(null);
        setStatus('authenticated');
        return verifiedUser;
      } catch (err) {
        if (sessionVersionRef.current !== version) {
          throw err;
        }
        const normalized = normalizeApiError(err, 'me');
        if (normalized.status === 401 || normalized.status === 403 || (normalized.status === null && !normalized.isNetworkError)) {
          clearStoredToken();
          activeTokenRef.current = null;
          setSessionId(sessionIdentityRef.current.invalidateSession());
          setToken(null);
          setUser(null);
          setStatus('unauthenticated');
          setErrorMessage(normalized.message);
          throw new Error(normalized.message);
        }
        sessionIdentityRef.current.markUnavailable();
        setPreviewInitSkipped(false);
        setToken(loginData.access_token);
        setUser(null);
        setStatus('unavailable');
        const msg = 'Sign-in succeeded, but session verification is temporarily unavailable. Please retry.';
        setErrorMessage(msg);
        throw new Error(msg);
      }
    },
    [clearExpiryTimer]
  );

  const syncRouteSession = useCallback(
    (pathname: string) => {
      if (isPublicPortfolioDemoEnabled() || isVisualPreviewLocation(pathname)) {
        return;
      }

      const stored = readStoredToken();
      if (previewInitSkippedRef.current) {
        previewInitSkippedRef.current = false;
        setPreviewInitSkipped(false);
        if (stored) {
          void verifyStoredSession(stored, { showInitializing: true });
        } else if (activeTokenRef.current) {
          clearSessionState(null);
        }
        return;
      }

      // Leaving preview after token removal, account switch, or expiry.
      if (!stored && activeTokenRef.current) {
        clearSessionState(null);
        return;
      }
      if (stored && stored !== activeTokenRef.current) {
        void verifyStoredSession(stored, { showInitializing: true });
        return;
      }
      if (stored && stored === activeTokenRef.current && status === 'authenticated') {
        const expMs = readTokenExpHintMs(stored);
        if (
          expMs !== null &&
          expMs <= Date.now() &&
          Date.now() - lastVerifiedAtRef.current >= TAB_REVALIDATE_THROTTLE_MS
        ) {
          void verifyStoredSession(stored);
        }
      }
    },
    [clearSessionState, status, verifyStoredSession]
  );

  const register = useCallback(
    async (payload: RegisterRequest): Promise<RegisterResponseData> => {
      if (isPublicPortfolioDemoEnabled()) {
        throw new Error('Registration is disabled in public portfolio demo mode.');
      }
      // Does NOT auto-login or persist any token.
      return registerRequest(payload);
    },
    []
  );

  const logout = useCallback(() => {
    // Client-side logout only; does not revoke JWT on the backend.
    clearSessionState(null);
  }, [clearSessionState]);

  const retrySessionVerification = useCallback(async () => {
    const stored = readStoredToken();
    if (!stored) {
      clearSessionState(null);
      return;
    }
    await verifyStoredSession(stored, { showInitializing: true });
  }, [clearSessionState, verifyStoredSession]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        sessionId,
        status,
        loading: status === 'initializing',
        previewInitSkipped,
        errorMessage,
        login,
        register,
        logout,
        retrySessionVerification,
        syncRouteSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

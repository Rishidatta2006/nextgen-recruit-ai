import { createContext, useContext } from 'react';
import type {
  AuthStatus,
  AuthUser,
  LoginRequest,
  RegisterRequest,
  RegisterResponseData,
} from '../types/auth';

export interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  /** Opaque monotonic in-memory session generation (never derived from JWT contents). */
  sessionId: number;
  status: AuthStatus;
  loading: boolean;
  previewInitSkipped: boolean;
  errorMessage: string | null;
  login: (credentials: LoginRequest) => Promise<AuthUser>;
  register: (payload: RegisterRequest) => Promise<RegisterResponseData>;
  logout: () => void;
  retrySessionVerification: () => Promise<void>;
  syncRouteSession: (pathname: string) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}

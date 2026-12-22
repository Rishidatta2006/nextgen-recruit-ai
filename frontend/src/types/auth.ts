export type AuthRole = 'applicant' | 'recruiter' | 'superadmin';
export type PublicRegisterRole = 'applicant' | 'recruiter';
export type AuthStatus =
  | 'initializing'
  | 'unauthenticated'
  | 'authenticated'
  | 'unavailable';

export interface AuthUser {
  user_id: number;
  name: string;
  email: string;
  role: AuthRole;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponseData {
  access_token: string;
  token_type: string;
  user_id: number;
  user_name: string;
  role: AuthRole;
}

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  role: PublicRegisterRole;
}

export interface RegisterResponseData {
  user_id: number;
  name: string;
  role: PublicRegisterRole;
}

export function isAuthRole(value: unknown): value is AuthRole {
  return value === 'applicant' || value === 'recruiter' || value === 'superadmin';
}

export function isPublicRegisterRole(value: unknown): value is PublicRegisterRole {
  return value === 'applicant' || value === 'recruiter';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function parseLoginResponseData(raw: unknown): LoginResponseData | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) {
    return null;
  }
  const d = raw.data;
  if (
    !isNonEmptyString(d.access_token) ||
    typeof d.token_type !== 'string' ||
    d.token_type.toLowerCase() !== 'bearer' ||
    !isPositiveInt(d.user_id) ||
    !isNonEmptyString(d.user_name) ||
    !isAuthRole(d.role)
  ) {
    return null;
  }
  return {
    access_token: d.access_token,
    token_type: d.token_type,
    user_id: d.user_id,
    user_name: d.user_name,
    role: d.role,
  };
}

export function parseRegisterResponseData(raw: unknown): RegisterResponseData | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) {
    return null;
  }
  const d = raw.data;
  if (
    !isPositiveInt(d.user_id) ||
    !isNonEmptyString(d.name) ||
    !isPublicRegisterRole(d.role)
  ) {
    return null;
  }
  return {
    user_id: d.user_id,
    name: d.name,
    role: d.role,
  };
}

export function parseMeResponseData(raw: unknown): AuthUser | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) {
    return null;
  }
  const d = raw.data;
  if (
    !isPositiveInt(d.user_id) ||
    !isNonEmptyString(d.name) ||
    !isNonEmptyString(d.email) ||
    !isAuthRole(d.role)
  ) {
    return null;
  }
  return {
    user_id: d.user_id,
    name: d.name,
    email: d.email,
    role: d.role,
  };
}

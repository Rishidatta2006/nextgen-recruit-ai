import api from './api';
import {
  parseLoginResponseData,
  parseMeResponseData,
  parseRegisterResponseData,
  type AuthUser,
  type LoginRequest,
  type LoginResponseData,
  type RegisterRequest,
  type RegisterResponseData,
} from '../types/auth';

export async function loginRequest(payload: LoginRequest): Promise<LoginResponseData> {
  const response = await api.post('/auth/login', {
    email: payload.email.trim().toLowerCase(),
    password: payload.password,
  });
  const parsed = parseLoginResponseData(response.data);
  if (!parsed) {
    throw new Error('Unexpected authentication response from server.');
  }
  return parsed;
}

export async function registerRequest(payload: RegisterRequest): Promise<RegisterResponseData> {
  const response = await api.post('/auth/register', {
    name: payload.name.trim(),
    email: payload.email.trim().toLowerCase(),
    password: payload.password,
    role: payload.role,
  });
  const parsed = parseRegisterResponseData(response.data);
  if (!parsed) {
    throw new Error('Unexpected registration response from server.');
  }
  return parsed;
}

export async function fetchMeRequest(tokenOverride?: string): Promise<AuthUser> {
  const response = await api.get(
    '/auth/me',
    tokenOverride
      ? { headers: { Authorization: `Bearer ${tokenOverride}` } }
      : undefined
  );
  const parsed = parseMeResponseData(response.data);
  if (!parsed) {
    throw new Error('Unexpected session identity response from server.');
  }
  return parsed;
}

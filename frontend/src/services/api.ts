import axios, { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';

export const TOKEN_STORAGE_KEY = 'token';
const LEGACY_USER_STORAGE_KEY = 'user';

const CONFIGURED_ENV_API_BASE_URL =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_API_BASE_URL
    : undefined;

export const API_BASE_URL: string = CONFIGURED_ENV_API_BASE_URL || '/api';

interface RequestAuthMeta {
  token: string;
  sessionVersion: number;
}

type UnauthorizedHandler = (
  failedToken: string,
  failedSessionVersion: number | null
) => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;
let sessionVersionGetter: (() => number) | null = null;
const requestAuthMeta = new WeakMap<InternalAxiosRequestConfig, RequestAuthMeta>();

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function setSessionVersionGetter(getter: (() => number) | null): void {
  sessionVersionGetter = getter;
}

export function readStoredToken(): string | null {
  try {
    const value = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    return value && value.trim().length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredToken(token: string): boolean {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.localStorage.removeItem(LEGACY_USER_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

export function clearStoredToken(): boolean {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_USER_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

function normalizePathPrefix(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

/**
 * Pure boundary check ensuring bearer tokens and centralized 401 logout
 * handling apply strictly to requests targeting the configured API origin
 * AND configured path prefix — never external URLs, protocol-relative URLs,
 * sibling prefixes (e.g. /api-other), or overridden request baseURLs.
 */
export function isTargetForConfiguredApi(
  url: string | undefined,
  configuredBaseUrl: string,
  windowOrigin: string,
  requestBaseUrl?: string
): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmedUrl = url.trim();
  if (!trimmedUrl) return false;

  // Reject protocol-relative URLs outright unless they match configured origin & path below.
  let configuredUrl: URL;
  try {
    configuredUrl = new URL(configuredBaseUrl, windowOrigin);
  } catch {
    return false;
  }

  let effectiveBase: URL = configuredUrl;
  if (requestBaseUrl !== undefined && requestBaseUrl !== configuredBaseUrl) {
    try {
      effectiveBase = new URL(requestBaseUrl, windowOrigin);
    } catch {
      return false;
    }
  }

  // Ensure URLs with trailing slash resolve relative paths inside the prefix.
  const configuredPrefix = normalizePathPrefix(configuredUrl.pathname);
  const configuredPrefixWithSlash =
    configuredPrefix === '/' ? '/' : `${configuredPrefix}/`;
  const effectiveBaseHref = effectiveBase.href.endsWith('/')
    ? effectiveBase.href
    : `${effectiveBase.href}/`;

  let targetUrl: URL;
  try {
    if (trimmedUrl.startsWith('\\')) {
      return false;
    }
    const isAbsoluteOrProtocolRelative =
      /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedUrl) || trimmedUrl.startsWith('//');
    if (isAbsoluteOrProtocolRelative) {
      targetUrl = new URL(trimmedUrl, windowOrigin);
    } else {
      // Match Axios combineURLs behavior: relative paths (with or without leading /)
      // resolve beneath effectiveBase when baseURL is present.
      const relativeWithoutLeadingSlash = trimmedUrl.replace(/^\/+/, '');
      targetUrl = new URL(relativeWithoutLeadingSlash, effectiveBaseHref);
    }
  } catch {
    return false;
  }

  if (targetUrl.origin !== configuredUrl.origin) {
    return false;
  }

  if (configuredPrefix === '/') {
    return true;
  }

  return (
    targetUrl.pathname === configuredPrefix ||
    targetUrl.pathname.startsWith(configuredPrefixWithSlash)
  );
}

function isRequestForConfiguredApi(config: InternalAxiosRequestConfig): boolean {
  return isTargetForConfiguredApi(
    config.url,
    API_BASE_URL,
    window.location.origin,
    config.baseURL
  );
}

function isAuthEndpointPath(url: string | undefined, target: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.pathname === target || parsed.pathname.endsWith(target);
  } catch {
    return url === target;
  }
}

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const headers = AxiosHeaders.from(config.headers);

  // Let the browser generate multipart boundary automatically for FormData.
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    headers.delete('Content-Type');
  }

  if (isRequestForConfiguredApi(config)) {
    const hasExplicitAuth = headers.has('Authorization');
    if (!hasExplicitAuth) {
      const token = readStoredToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const authHeader = headers.get('Authorization');
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const tokenValue = authHeader.slice('Bearer '.length).trim();
      if (tokenValue) {
        requestAuthMeta.set(config, {
          token: tokenValue,
          sessionVersion: sessionVersionGetter ? sessionVersionGetter() : -1,
        });
      }
    }
  }

  config.headers = headers;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && error.config) {
      const reqUrl = error.config.url;
      const isPublicAuth =
        isAuthEndpointPath(reqUrl, '/auth/login') ||
        isAuthEndpointPath(reqUrl, '/auth/register');
      // /auth/me rejections are handled explicitly by AuthProvider so session
      // restoration and concurrent generation checks stay authoritative.
      const isMeCheck = isAuthEndpointPath(reqUrl, '/auth/me');

      if (
        !isPublicAuth &&
        !isMeCheck &&
        unauthorizedHandler &&
        isRequestForConfiguredApi(error.config)
      ) {
        const meta = requestAuthMeta.get(error.config);
        if (meta && meta.sessionVersion >= 0) {
          unauthorizedHandler(meta.token, meta.sessionVersion);
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;

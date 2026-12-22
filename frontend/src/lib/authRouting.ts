import type { AuthRole } from '../types/auth';

const STATIC_ROLE_ROUTES: Record<AuthRole, readonly string[]> = {
  applicant: [
    '/applicant/dashboard',
    '/applicant/profile',
    '/applicant/jobs',
    '/applicant/applications',
    '/applicant/interviews',
  ],
  recruiter: [
    '/recruiter/dashboard',
    '/recruiter/profile',
    '/recruiter/post-job',
    '/recruiter/jobs',
    '/recruiter/applicants',
    '/recruiter/candidate-performance',
  ],
  superadmin: [
    '/admin/dashboard',
    '/admin/recruiter-approvals',
    '/admin/current-recruiters',
    '/admin/job-approvals',
    '/admin/question-bank',
    '/admin/coding-questions',
    '/admin/users-management',
    '/admin/analytics',
  ],
};

const DYNAMIC_APPLICANT_ROUTE_PATTERNS: readonly RegExp[] = [
  /^\/applicant\/ai-interview\/[A-Za-z0-9_-]+$/,
  /^\/applicant\/exam\/[A-Za-z0-9_-]+$/,
  /^\/applicant\/feedback\/[A-Za-z0-9_-]+$/,
];

const BLOCKED_RETURN_PREFIXES = ['/login', '/register', '/forgot-password', '/__preview'];

export function getRoleDashboardPath(role: AuthRole): string {
  switch (role) {
    case 'superadmin':
      return '/admin/dashboard';
    case 'recruiter':
      return '/recruiter/dashboard';
    case 'applicant':
      return '/applicant/dashboard';
  }
}

function isAuthorizedPathname(pathname: string, role: AuthRole): boolean {
  if (STATIC_ROLE_ROUTES[role].includes(pathname)) {
    return true;
  }
  if (role === 'applicant') {
    return DYNAMIC_APPLICANT_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
  }
  return false;
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates an optional post-login return path strictly against recognized,
 * authorized internal routes for the backend-verified role.
 * Rejects external URLs, protocol-relative paths, backslashes, ambiguous
 * percent-encoding, fragments, preview routes, auth routes, and wrong-role routes.
 */
export function getSafeReturnPath(rawFrom: unknown, role: AuthRole): string {
  const fallback = getRoleDashboardPath(role);
  if (typeof rawFrom !== 'string' || rawFrom.length === 0 || rawFrom.length > 512) {
    return fallback;
  }

  if (!rawFrom.startsWith('/') || rawFrom.startsWith('//') || rawFrom.includes('\\')) {
    return fallback;
  }

  // Reject ASCII control chars or fragments
  if (hasControlChar(rawFrom) || rawFrom.includes('#')) {
    return fallback;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawFrom);
  } catch {
    return fallback;
  }

  if (
    decoded.includes('\\') ||
    decoded.includes('..') ||
    decoded.startsWith('//') ||
    hasControlChar(decoded)
  ) {
    return fallback;
  }

  const queryIndex = rawFrom.indexOf('?');
  const rawPathname = queryIndex >= 0 ? rawFrom.slice(0, queryIndex) : rawFrom;
  const rawSearch = queryIndex >= 0 ? rawFrom.slice(queryIndex) : '';

  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return fallback;
  }

  // Reject encoded path separators or traversal tricks
  if (decodedPathname !== rawPathname) {
    return fallback;
  }

  if (BLOCKED_RETURN_PREFIXES.some((prefix) => decodedPathname === prefix || decodedPathname.startsWith(`${prefix}/`))) {
    return fallback;
  }

  if (!isAuthorizedPathname(rawPathname, role)) {
    return fallback;
  }

  return `${rawPathname}${rawSearch}`;
}

export function isVisualPreviewLocation(pathname: string): boolean {
  const previewEnabled =
    (import.meta.env.DEV && import.meta.env.VITE_VISUAL_PREVIEW === 'true') ||
    import.meta.env.VITE_PUBLIC_PORTFOLIO_DEMO === 'true';
  return (
    previewEnabled &&
    (pathname === '/__preview' || pathname.startsWith('/__preview/'))
  );
}

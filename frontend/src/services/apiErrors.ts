import axios from 'axios';

export interface NormalizedApiError {
  status: number | null;
  message: string;
  fieldErrors: Record<string, string>;
  retryAfterSeconds: number | null;
  isNetworkError: boolean;
  isTimeout: boolean;
}

interface ValidationItem {
  loc?: unknown;
  msg?: unknown;
}

function parseRetryAfter(value: unknown): number | null {
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.ceil(value);
  }
  return null;
}

function sanitizeValidationMessage(msg: string): string {
  // Remove Pydantic "Value error, " prefix without leaking input values
  const cleaned = msg.replace(/^Value error,\s*/i, '').trim();
  if (cleaned.toLowerCase().includes('not a valid email')) {
    return 'Enter a valid email address.';
  }
  return cleaned;
}

function mapValidationField(loc: unknown): string | null {
  if (!Array.isArray(loc) || loc.length === 0) return null;
  const last = loc[loc.length - 1];
  if (typeof last !== 'string') return null;
  if (last === 'name') return 'fullName';
  return last;
}

function extractValidationDetails(detail: unknown): {
  summary: string | null;
  fieldErrors: Record<string, string>;
} {
  const fieldErrors: Record<string, string> = {};
  if (!Array.isArray(detail)) {
    return { summary: null, fieldErrors };
  }
  const messages: string[] = [];
  for (const item of detail as ValidationItem[]) {
    if (typeof item !== 'object' || item === null) continue;
    if (typeof item.msg === 'string') {
      const cleanMsg = sanitizeValidationMessage(item.msg);
      if (cleanMsg) {
        const field = mapValidationField(item.loc);
        if (field && !fieldErrors[field]) {
          fieldErrors[field] = cleanMsg;
        }
        messages.push(cleanMsg);
      }
    }
  }
  return {
    summary: messages[0] ?? null,
    fieldErrors,
  };
}

function formatRetryWindow(seconds: number | null): string {
  if (!seconds) return 'Please wait and try again.';
  if (seconds >= 3600) {
    const hours = Math.ceil(seconds / 3600);
    return `Please try again in about ${hours} hour${hours === 1 ? '' : 's'}.`;
  }
  if (seconds >= 60) {
    const mins = Math.ceil(seconds / 60);
    return `Please try again in about ${mins} minute${mins === 1 ? '' : 's'}.`;
  }
  return `Please try again in ${seconds} seconds.`;
}

export function normalizeApiError(
  error: unknown,
  context: 'login' | 'register' | 'me' | 'generic' = 'generic'
): NormalizedApiError {
  if (axios.isAxiosError(error)) {
    const isTimeout =
      error.code === 'ECONNABORTED' ||
      (typeof error.message === 'string' && error.message.toLowerCase().includes('timeout'));

    if (!error.response) {
      return {
        status: null,
        message: isTimeout
          ? 'The request timed out. Please try again.'
          : 'Unable to reach the server. Check your connection and try again.',
        fieldErrors: {},
        retryAfterSeconds: null,
        isNetworkError: true,
        isTimeout,
      };
    }

    const status = error.response.status;
    const headers = error.response.headers as Record<string, unknown> | undefined;
    const retryAfterSeconds = parseRetryAfter(headers?.['retry-after']);
    const data = error.response.data as Record<string, unknown> | undefined;
    const detail = data?.detail;

    if (status === 429) {
      return {
        status,
        message: `Too many requests. ${formatRetryWindow(retryAfterSeconds)}`,
        fieldErrors: {},
        retryAfterSeconds,
        isNetworkError: false,
        isTimeout: false,
      };
    }

    if (status === 401) {
      return {
        status,
        message:
          context === 'login'
            ? 'Invalid email or password.'
            : 'Your session has expired or is no longer valid. Please sign in again.',
        fieldErrors: {},
        retryAfterSeconds: null,
        isNetworkError: false,
        isTimeout: false,
      };
    }

    if (status === 403) {
      const safeDetail =
        context === 'register' && typeof detail === 'string' && detail.toLowerCase().includes('super admin')
          ? 'Administrator accounts cannot be registered publicly.'
          : 'You do not have permission to perform this action.';
      return {
        status,
        message: safeDetail,
        fieldErrors: {},
        retryAfterSeconds: null,
        isNetworkError: false,
        isTimeout: false,
      };
    }

    if (status === 422) {
      const { summary, fieldErrors } = extractValidationDetails(detail);
      return {
        status,
        message: summary || 'Please check the entered information and try again.',
        fieldErrors,
        retryAfterSeconds: null,
        isNetworkError: false,
        isTimeout: false,
      };
    }

    if (status === 400 && context === 'register' && typeof detail === 'string' && detail.toLowerCase().includes('email already registered')) {
      return {
        status,
        message: 'An account with this email address already exists.',
        fieldErrors: { email: 'An account with this email address already exists.' },
        retryAfterSeconds: null,
        isNetworkError: false,
        isTimeout: false,
      };
    }

    if (status >= 500) {
      return {
        status,
        message: 'The server encountered an error. Please try again later.',
        fieldErrors: {},
        retryAfterSeconds: null,
        isNetworkError: false,
        isTimeout: false,
      };
    }

    return {
      status,
      message: 'The request could not be completed. Please try again.',
      fieldErrors: {},
      retryAfterSeconds: null,
      isNetworkError: false,
      isTimeout: false,
    };
  }

  if (error instanceof Error && error.message) {
    return {
      status: null,
      message: error.message,
      fieldErrors: {},
      retryAfterSeconds: null,
      isNetworkError: false,
      isTimeout: false,
    };
  }

  return {
    status: null,
    message: 'An unexpected error occurred. Please try again.',
    fieldErrors: {},
    retryAfterSeconds: null,
    isNetworkError: false,
    isTimeout: false,
  };
}

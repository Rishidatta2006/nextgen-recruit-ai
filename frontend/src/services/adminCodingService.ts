import api from './api.ts';
import { normalizeApiError } from './apiErrors.ts';
import { AdminResponseError, isAdminRequestAborted } from './adminService.ts';
import {
  parseAdminCodingItem,
  parseAdminCodingListResponse,
  type AdminCodingQuestion,
  type CodingCreatePayload,
  type CodingFieldErrors,
} from '../types/adminCoding.ts';

export interface FormattedCodingError {
  kind: 'auth' | 'not_found' | 'conflict' | 'validation' | 'rate_limit' | 'uncertain' | 'invalid' | 'generic';
  status: number | null;
  message: string;
  fieldErrors?: CodingFieldErrors;
  requiresRefresh: boolean;
  lockAction: boolean;
}

const KNOWN_TOP_LEVEL_FIELDS = new Set<string>([
  'title',
  'description',
  'difficulty',
  'allowed_languages',
  'language',
  'input_format',
  'output_format',
  'constraints',
  'sample_input',
  'sample_output',
  'hidden_test_cases',
  'time_limit',
]);

/**
 * Map FastAPI/Pydantic 422 errors strictly to sanitized generic copy.
 * NEVER echoes submitted hidden_test_cases values, inputs, expected outputs,
 * sample values, or raw Pydantic `input` payloads.
 */
function extractSafeCodingFieldErrors(error: unknown): {
  fieldErrors: CodingFieldErrors;
  summary: string | null;
} {
  const fieldErrors: CodingFieldErrors = {};
  let summary: string | null = null;
  if (typeof error !== 'object' || error === null || !('response' in error)) {
    return { fieldErrors, summary };
  }
  const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
  if (!Array.isArray(detail)) {
    return { fieldErrors, summary };
  }

  const caseNotices: string[] = [];

  for (const item of detail) {
    if (typeof item !== 'object' || item === null) continue;
    const loc = Array.isArray((item as { loc?: unknown }).loc)
      ? ((item as { loc: unknown[] }).loc)
      : [];
    const rawMsg =
      typeof (item as { msg?: unknown }).msg === 'string'
        ? (item as { msg: string }).msg.toLowerCase()
        : '';

    const tcIdxPos = loc.indexOf('hidden_test_cases');
    if (tcIdxPos !== -1 && tcIdxPos + 1 < loc.length && typeof loc[tcIdxPos + 1] === 'number') {
      const caseNum = (loc[tcIdxPos + 1] as number) + 1;
      const subField = loc[tcIdxPos + 2];
      const fieldLabel =
        subField === 'input'
          ? 'input'
          : subField === 'expected_output'
          ? 'expected output'
          : 'structure';
      caseNotices.push(`Hidden test case #${caseNum} (${fieldLabel}) failed validation.`);
      continue;
    }

    if (rawMsg.includes('conflicting expected_output')) {
      fieldErrors.hidden_test_cases =
        'Conflicting expected outputs were supplied for an identical hidden test case input.';
      continue;
    }
    if (rawMsg.includes('duplicate hidden test')) {
      fieldErrors.hidden_test_cases = 'Duplicate hidden test cases are not permitted.';
      continue;
    }
    if (rawMsg.includes('serialized payload') || rawMsg.includes('bytes')) {
      fieldErrors.hidden_test_cases = 'Hidden test cases exceed the maximum aggregate byte limit.';
      continue;
    }
    if (rawMsg.includes('at most') && rawMsg.includes('hidden_test_cases')) {
      fieldErrors.hidden_test_cases = 'Hidden test cases exceed the maximum permitted count.';
      continue;
    }
    if (rawMsg.includes('extra')) {
      summary = 'Unexpected or server-controlled fields were rejected by the server.';
      continue;
    }

    const lastKey = loc.length > 0 ? String(loc[loc.length - 1]) : '';
    if (KNOWN_TOP_LEVEL_FIELDS.has(lastKey)) {
      if (lastKey === 'language' || lastKey === 'allowed_languages') {
        fieldErrors.allowed_languages = 'Please select valid unique supported programming languages.';
      } else if (lastKey === 'time_limit') {
        fieldErrors.time_limit = 'Time limit must be a finite number between 0.1 and 15 seconds.';
      } else if (rawMsg.includes('empty')) {
        fieldErrors[lastKey as keyof CodingFieldErrors] = 'This field is required.' as never;
      } else if (rawMsg.includes('fewer')) {
        fieldErrors[lastKey as keyof CodingFieldErrors] =
          'Value exceeds maximum permitted length.' as never;
      } else {
        fieldErrors[lastKey as keyof CodingFieldErrors] =
          'Please provide a valid value for this field.' as never;
      }
    }
  }

  if (caseNotices.length > 0) {
    fieldErrors.hidden_test_cases = Array.from(new Set(caseNotices)).join(' ');
  }

  return { fieldErrors, summary };
}

export function formatCodingApiError(
  error: unknown,
  operation: 'list' | 'detail' | 'create'
): FormattedCodingError {
  if (error instanceof AdminResponseError) {
    if (operation === 'create') {
      return {
        kind: 'uncertain',
        status: null,
        message:
          'The server returned an unexpected response after submitting the coding question. Creation could not be confirmed; refresh the directory and review it before resubmitting.',
        requiresRefresh: true,
        lockAction: true,
      };
    }
    return {
      kind: 'invalid',
      status: null,
      message: error.message,
      requiresRefresh: false,
      lockAction: false,
    };
  }

  if (isAdminRequestAborted(error)) {
    return {
      kind: 'uncertain',
      status: null,
      message:
        operation === 'create'
          ? 'The creation request was interrupted before confirmation. Refresh the directory and check whether the question was saved.'
          : 'Request cancelled.',
      requiresRefresh: operation === 'create',
      lockAction: operation === 'create',
    };
  }

  const normalized = normalizeApiError(error, 'generic');

  if (normalized.isNetworkError || normalized.isTimeout) {
    return {
      kind: 'uncertain',
      status: null,
      message:
        operation === 'create'
          ? 'Network error or timeout while submitting the coding question. The server may or may not have saved it. Refresh the directory and acknowledge your review before trying again.'
          : operation === 'detail'
          ? 'Could not reach the server to load this coding question. Verify the backend is running and try again.'
          : 'Could not reach the server to load coding questions. Verify the backend is running and try again.',
      requiresRefresh: operation === 'create',
      lockAction: operation === 'create',
    };
  }

  if (normalized.status === 401) {
    return {
      kind: 'auth',
      status: 401,
      message: 'Your administrator session has expired or is no longer valid. Please sign in again.',
      requiresRefresh: false,
      lockAction: true,
    };
  }

  if (normalized.status === 403) {
    return {
      kind: 'auth',
      status: 403,
      message: 'Access denied. Administrator (superadmin) permission is required.',
      requiresRefresh: false,
      lockAction: true,
    };
  }

  if (normalized.status === 404) {
    return {
      kind: 'not_found',
      status: 404,
      message: 'This coding question could not be found.',
      requiresRefresh: operation === 'detail',
      lockAction: false,
    };
  }

  if (normalized.status === 422) {
    const { fieldErrors, summary } =
      operation === 'create'
        ? extractSafeCodingFieldErrors(error)
        : { fieldErrors: {}, summary: null };
    return {
      kind: 'validation',
      status: 422,
      message:
        summary ||
        'One or more fields failed validation. Please review the highlighted fields and try again.',
      fieldErrors,
      requiresRefresh: false,
      lockAction: false,
    };
  }

  if (normalized.status === 429) {
    return {
      kind: 'rate_limit',
      status: 429,
      message: 'Too many creation requests. Please wait a moment before trying again.',
      requiresRefresh: false,
      lockAction: false,
    };
  }

  if (normalized.status !== null && normalized.status >= 500) {
    return {
      kind: 'uncertain',
      status: normalized.status,
      message:
        operation === 'create'
          ? 'A server error occurred while saving the coding question. Creation could not be confirmed; refresh the directory and review it before resubmitting.'
          : operation === 'detail'
          ? 'Unable to load this coding question due to a server error. Please retry shortly.'
          : 'Unable to load coding questions due to a server error. Please retry shortly.',
      requiresRefresh: operation === 'create',
      lockAction: operation === 'create',
    };
  }

  return {
    kind: operation === 'create' ? 'uncertain' : 'generic',
    status: normalized.status,
    message:
      operation === 'create'
        ? 'Unable to confirm whether the coding question was created. Refresh the directory before resubmitting.'
        : operation === 'detail'
        ? 'Unable to load this coding question right now.'
        : 'Unable to load coding questions right now.',
    requiresRefresh: operation === 'create',
    lockAction: operation === 'create',
  };
}

/**
 * Fetch all coding questions from GET /coding-questions (bare JSON array).
 * Superadmin only; includes legacy malformed records and hidden test cases.
 */
export async function fetchAdminCodingQuestions(
  signal?: AbortSignal
): Promise<AdminCodingQuestion[]> {
  const response = await api.get('/coding-questions', { signal });
  const parsed = parseAdminCodingListResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Fetch authoritative single coding question from GET /coding-questions/{id}.
 * Superadmin only.
 */
export async function fetchAdminCodingQuestionById(
  id: number,
  signal?: AbortSignal
): Promise<AdminCodingQuestion> {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new AdminResponseError('invalid', 'Invalid coding question identifier.');
  }
  const response = await api.get(`/coding-questions/${id}`, { signal });
  const parsed = parseAdminCodingItem(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Create a coding question via POST /coding-questions (HTTP 201 Created).
 * Preserves exact whitespace in sample_input, sample_output, and hidden_test_cases.
 * Never executes code, never retries, and never exposes update/delete operations.
 */
export async function createAdminCodingQuestion(
  payload: CodingCreatePayload
): Promise<AdminCodingQuestion> {
  const body = {
    title: payload.title,
    description: payload.description,
    difficulty: payload.difficulty,
    language: payload.language,
    allowed_languages: [...payload.allowed_languages],
    input_format: payload.input_format,
    output_format: payload.output_format,
    constraints: payload.constraints,
    sample_input: payload.sample_input,
    sample_output: payload.sample_output,
    hidden_test_cases: payload.hidden_test_cases.map((tc) => ({
      input: tc.input,
      expected_output: tc.expected_output,
    })),
    time_limit: payload.time_limit,
  };
  const response = await api.post('/coding-questions', body);
  const parsed = parseAdminCodingItem(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

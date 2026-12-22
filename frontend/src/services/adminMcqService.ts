import api from './api.ts';
import { normalizeApiError } from './apiErrors.ts';
import {
  AdminResponseError,
  isAdminRequestAborted,
} from './adminService.ts';
import {
  parseAdminMcqItem,
  parseAdminMcqListResponse,
  type AdminMcqQuestion,
  type McqCreatePayload,
  type McqFieldErrors,
} from '../types/adminMcq.ts';

export interface FormattedMcqError {
  kind: 'auth' | 'not_found' | 'conflict' | 'validation' | 'rate_limit' | 'uncertain' | 'invalid' | 'generic';
  status: number | null;
  message: string;
  fieldErrors?: McqFieldErrors;
  requiresRefresh: boolean;
  lockAction: boolean;
}

const KNOWN_MCQ_FIELDS = new Set<keyof McqFieldErrors>([
  'question_text',
  'skill_tag',
  'topic',
  'difficulty_level',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'correct_answer',
]);

/**
 * Map FastAPI/Pydantic 422 errors strictly to sanitized field-level copy.
 * NEVER echoes submitted `input` values, question text, options, or correct_answer.
 */
function extractSafeMcqFieldErrors(error: unknown): McqFieldErrors {
  const fieldErrors: McqFieldErrors = {};
  if (typeof error !== 'object' || error === null || !('response' in error)) {
    return fieldErrors;
  }
  const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
  if (!Array.isArray(detail)) {
    return fieldErrors;
  }

  for (const item of detail) {
    if (typeof item !== 'object' || item === null) continue;
    const loc = (item as { loc?: unknown }).loc;
    const msg = (item as { msg?: unknown }).msg;
    const rawMsg = typeof msg === 'string' ? msg : '';

    const lastKey =
      Array.isArray(loc) && loc.length > 0 ? String(loc[loc.length - 1]) : '';

    if (rawMsg.toLowerCase().includes('distinct')) {
      fieldErrors.form = 'All four answer options must be distinct (case-insensitive).';
      continue;
    }

    if (KNOWN_MCQ_FIELDS.has(lastKey as keyof McqFieldErrors)) {
      const k = lastKey as keyof McqFieldErrors;
      if (rawMsg.toLowerCase().includes('empty') || rawMsg.toLowerCase().includes('required')) {
        fieldErrors[k] = 'This field is required.';
      } else if (rawMsg.toLowerCase().includes('fewer')) {
        fieldErrors[k] = 'Value exceeds maximum permitted length.';
      } else {
        fieldErrors[k] = 'Please provide a valid value for this field.';
      }
    } else if (rawMsg.toLowerCase().includes('question_type')) {
      fieldErrors.form = 'Only MCQ questions are supported on this endpoint.';
    } else if (rawMsg.toLowerCase().includes('extra')) {
      fieldErrors.form = 'Unexpected fields were rejected by the server.';
    }
  }
  return fieldErrors;
}

export function formatMcqApiError(
  error: unknown,
  operation: 'list' | 'create' | 'approve'
): FormattedMcqError {
  if (error instanceof AdminResponseError) {
    if (operation === 'list') {
      return {
        kind: 'invalid',
        status: null,
        message: error.message,
        requiresRefresh: false,
        lockAction: false,
      };
    }
    return {
      kind: 'uncertain',
      status: null,
      message:
        operation === 'create'
          ? 'The server returned an unexpected response after submitting the question. Creation could not be confirmed; refresh the question bank to check whether it was saved before trying again.'
          : 'The server returned an unexpected response after the approval request. The final outcome could not be confirmed; refresh the question bank before trying again.',
      requiresRefresh: true,
      lockAction: true,
    };
  }

  if (isAdminRequestAborted(error)) {
    return {
      kind: 'uncertain',
      status: null,
      message:
        operation === 'list'
          ? 'Request cancelled.'
          : operation === 'create'
          ? 'The creation request was interrupted before confirmation. Refresh the question bank to check whether the question was saved.'
          : 'The approval request was interrupted before confirmation. Refresh the question bank to check the current status.',
      requiresRefresh: operation !== 'list',
      lockAction: operation !== 'list',
    };
  }

  const normalized = normalizeApiError(error, 'generic');

  if (normalized.isNetworkError || normalized.isTimeout) {
    return {
      kind: 'uncertain',
      status: null,
      message:
        operation === 'list'
          ? 'Could not reach the server to load the MCQ question bank. Verify the backend is running and try again.'
          : operation === 'create'
          ? 'Network error or timeout while submitting the question. The server may or may not have saved it. Refresh the question bank and check before resubmitting.'
          : 'Network error or timeout while approving the question. The server may or may not have saved this change. Refresh the question bank before trying again.',
      requiresRefresh: operation !== 'list',
      lockAction: operation !== 'list',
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
      message: 'This question could not be found. Refreshing the question bank.',
      requiresRefresh: true,
      lockAction: true,
    };
  }

  if (normalized.status === 409) {
    // Backend returns sanitized messages (no question text, options, or correct_answer).
    const rawDetail =
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      typeof (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail ===
        'string'
        ? (error as { response: { data: { detail: string } } }).response.data.detail.trim()
        : '';
    const safeDetail = rawDetail.length > 0 && rawDetail.length <= 240 ? rawDetail : '';
    return {
      kind: 'conflict',
      status: 409,
      message:
        safeDetail ||
        'This question may already have been reviewed or does not satisfy approval requirements. Refresh the question bank before trying again.',
      requiresRefresh: true,
      lockAction: true,
    };
  }

  if (normalized.status === 422) {
    const fieldErrors = operation === 'create' ? extractSafeMcqFieldErrors(error) : {};
    return {
      kind: 'validation',
      status: 422,
      message:
        fieldErrors.form ||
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
      message: 'Too many requests. Please wait a moment before trying again.',
      requiresRefresh: false,
      lockAction: false,
    };
  }

  if (normalized.status !== null && normalized.status >= 500) {
    return {
      kind: 'uncertain',
      status: normalized.status,
      message:
        operation === 'list'
          ? 'Unable to load the MCQ question bank due to a server error. Please retry shortly.'
          : operation === 'create'
          ? 'A server error occurred while saving the question. Creation could not be confirmed; refresh the question bank before resubmitting.'
          : 'A server error occurred while approving the question. The final outcome could not be confirmed; refresh the question bank before trying again.',
      requiresRefresh: operation !== 'list',
      lockAction: operation !== 'list',
    };
  }

  return {
    kind: operation === 'list' ? 'generic' : 'uncertain',
    status: normalized.status,
    message:
      operation === 'list'
        ? 'Unable to load the MCQ question bank right now.'
        : operation === 'create'
        ? 'Unable to confirm whether the question was created. Refresh the question bank before resubmitting.'
        : 'Unable to confirm the question approval outcome. Refresh the question bank before trying again.',
    requiresRefresh: operation !== 'list',
    lockAction: operation !== 'list',
  };
}

/**
 * Fetch all MCQ questions from GET /admin/questions (bare JSON array).
 * Superadmin only; includes historical legacy invalid rows.
 */
export async function fetchAdminMcqQuestions(
  signal?: AbortSignal
): Promise<AdminMcqQuestion[]> {
  const response = await api.get('/admin/questions', { signal });
  const parsed = parseAdminMcqListResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Create a new pending MCQ question via POST /admin/questions.
 * Allow-lists exact creation fields only; never auto-approves; never retries.
 */
export async function createAdminMcqQuestion(
  payload: McqCreatePayload
): Promise<AdminMcqQuestion> {
  const body = {
    question_text: payload.question_text,
    skill_tag: payload.skill_tag,
    topic: payload.topic,
    difficulty_level: payload.difficulty_level,
    question_type: 'MCQ' as const,
    option_a: payload.option_a,
    option_b: payload.option_b,
    option_c: payload.option_c,
    option_d: payload.option_d,
    correct_answer: payload.correct_answer,
  };
  const response = await api.post('/admin/questions', body);
  const parsed = parseAdminMcqItem(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Approve a valid pending MCQ question via PUT /admin/questions/{question_id}/approve.
 * No request body and no invented review revision (content is immutable via API;
 * backend locks the row and revalidates content before pending -> approved).
 */
export async function approveAdminMcqQuestion(
  questionId: number
): Promise<AdminMcqQuestion> {
  if (!Number.isSafeInteger(questionId) || questionId <= 0) {
    throw new AdminResponseError('invalid', 'Invalid question identifier.');
  }
  const response = await api.put(`/admin/questions/${questionId}/approve`);
  const parsed = parseAdminMcqItem(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

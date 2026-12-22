import axios from 'axios';
import api from './api.ts';
import { normalizeApiError } from './apiErrors.ts';
import {
  normalizeJobReviewRevision,
  normalizeRecruiterReviewRevision,
  parseAdminAnalyticsResponse,
  parseAdminUsersResponse,
  parseCurrentRecruitersResponse,
  parseJobMutationResponse,
  parsePendingJobsResponse,
  parsePendingRecruitersResponse,
  parseRecruiterMutationResponse,
  type AdminAnalyticsData,
  type AdminCurrentRecruiter,
  type AdminJobAction,
  type AdminJobMutationResult,
  type AdminPendingJob,
  type AdminPendingRecruiter,
  type AdminRecruiterAction,
  type AdminRecruiterMutationResult,
  type AdminUserDirectoryRecord,
} from '../types/admin.ts';

export class AdminResponseError extends Error {
  readonly kind: 'invalid' | 'inconsistent';
  readonly issues: string[];

  constructor(kind: 'invalid' | 'inconsistent', message: string, issues: string[] = []) {
    super(message);
    this.name = 'AdminResponseError';
    this.kind = kind;
    this.issues = issues;
  }
}

export function isAdminRequestAborted(error: unknown): boolean {
  if (axios.isCancel(error)) return true;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    const name = (error as { name?: unknown }).name;
    if (code === 'ERR_CANCELED' || name === 'CanceledError' || name === 'AbortError') {
      return true;
    }
  }
  return false;
}

export function formatAdminApiError(error: unknown): {
  message: string;
  status: number | null;
  kind: 'auth' | 'network' | 'invalid' | 'inconsistent' | 'server' | 'generic';
  issues?: string[];
} {
  if (error instanceof AdminResponseError) {
    return {
      message: error.message,
      status: null,
      kind: error.kind,
      issues: error.issues,
    };
  }

  const normalized = normalizeApiError(error, 'generic');

  if (normalized.isNetworkError || normalized.isTimeout) {
    return {
      message: 'Could not reach the server to load platform analytics. Verify the backend is running and try again.',
      status: null,
      kind: 'network',
    };
  }

  if (normalized.status === 401) {
    return {
      message: 'Your administrator session has expired or is no longer valid. Please sign in again.',
      status: 401,
      kind: 'auth',
    };
  }

  if (normalized.status === 403) {
    return {
      message: 'Access denied. Administrator (superadmin) permission is required.',
      status: 403,
      kind: 'auth',
    };
  }

  if (normalized.status === 429) {
    return {
      message: normalized.message || 'Too many requests. Please wait a moment and try again.',
      status: 429,
      kind: 'generic',
    };
  }

  if (normalized.status !== null && normalized.status >= 500) {
    return {
      message: 'Platform analytics are temporarily unavailable due to a server error. Please retry shortly.',
      status: normalized.status,
      kind: 'server',
    };
  }

  return {
    message: normalized.message || 'Unable to load platform analytics right now.',
    status: normalized.status,
    kind: 'generic',
  };
}

/**
 * Fetch authoritative aggregate platform analytics from GET /admin/analytics.
 * Never falls back to synthetic/mock records on failure or malformed payloads.
 */
export async function fetchAdminAnalytics(signal?: AbortSignal): Promise<AdminAnalyticsData> {
  const response = await api.get('/admin/analytics', { signal });
  const parsed = parseAdminAnalyticsResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  if (parsed.status === 'inconsistent') {
    throw new AdminResponseError('inconsistent', parsed.reason, parsed.issues);
  }
  return parsed.data;
}

export type AdminMutationErrorKind =
  | 'invalid_revision'
  | 'auth'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'rate_limit'
  | 'uncertain'
  | 'generic';

export interface FormattedRecruiterMutationError {
  kind: AdminMutationErrorKind;
  status: number | null;
  message: string;
  requiresRefresh: boolean;
  lockRecord: boolean;
}

/**
 * Strip any accidental rv1./jv1. token fragments from user-visible error copy.
 */
function sanitizeMutationMessage(message: string): string {
  return message.replace(/\b(?:rv1|jv1)\.[A-Za-z0-9_-]{8,}\b/g, '[redacted]');
}

export function formatRecruiterMutationError(
  error: unknown,
  action: AdminRecruiterAction
): FormattedRecruiterMutationError {
  const verb = action === 'approve' ? 'approval' : 'rejection';

  if (error instanceof AdminResponseError) {
    return {
      kind: 'uncertain',
      status: null,
      message: `The server returned an unexpected response after the ${verb} request. The final outcome could not be confirmed; refresh the list before taking another action.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (isAdminRequestAborted(error)) {
    return {
      kind: 'uncertain',
      status: null,
      message: `The ${verb} request was interrupted before confirmation was received. Refresh the pending list to verify the current status.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  const normalized = normalizeApiError(error, 'generic');

  if (normalized.isNetworkError || normalized.isTimeout) {
    return {
      kind: 'uncertain',
      status: null,
      message: `Network error or timeout while submitting the ${verb}. The server may or may not have saved this decision. Refresh the list to confirm before retrying.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 401) {
    return {
      kind: 'auth',
      status: 401,
      message: 'Your administrator session has expired or is no longer valid. Please sign in again.',
      requiresRefresh: false,
      lockRecord: true,
    };
  }

  if (normalized.status === 403) {
    return {
      kind: 'auth',
      status: 403,
      message: 'Access denied. Administrator (superadmin) permission is required.',
      requiresRefresh: false,
      lockRecord: true,
    };
  }

  if (normalized.status === 404) {
    return {
      kind: 'not_found',
      status: 404,
      message: 'This recruiter profile is no longer available. Refreshing the pending list.',
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 409) {
    return {
      kind: 'conflict',
      status: 409,
      message:
        'Company profile information or verification status changed after you opened this review. Reload the latest details and review again before deciding.',
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 400) {
    return {
      kind: 'invalid_revision',
      status: 400,
      message:
        'The review revision was rejected as invalid. Refresh the pending list to load a current record before reviewing again.',
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 422) {
    return {
      kind: 'validation',
      status: 422,
      message: sanitizeMutationMessage(
        normalized.message ||
          'The review request failed validation. Refresh the pending list and try again.'
      ),
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 429) {
    return {
      kind: 'rate_limit',
      status: 429,
      message: 'Too many requests. Please wait a moment before trying again.',
      requiresRefresh: false,
      lockRecord: false,
    };
  }

  if (normalized.status !== null && normalized.status >= 500) {
    return {
      kind: 'uncertain',
      status: normalized.status,
      message: `A server error occurred during the ${verb}. The final outcome could not be confirmed; refresh the list before taking another action.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  return {
    kind: 'uncertain',
    status: normalized.status,
    message: sanitizeMutationMessage(
      normalized.message ||
        `Unable to confirm the ${verb} outcome. Refresh the list before taking another action.`
    ),
    requiresRefresh: true,
    lockRecord: true,
  };
}

export function formatAdminDirectoryApiError(
  error: unknown,
  resourceLabel: string
): {
  message: string;
  status: number | null;
  kind: 'auth' | 'network' | 'invalid' | 'server' | 'generic';
} {
  if (error instanceof AdminResponseError) {
    return {
      message: error.message,
      status: null,
      kind: 'invalid',
    };
  }

  const normalized = normalizeApiError(error, 'generic');

  if (normalized.isNetworkError || normalized.isTimeout) {
    return {
      message: `Could not reach the server to load ${resourceLabel}. Verify the backend is running and try again.`,
      status: null,
      kind: 'network',
    };
  }

  if (normalized.status === 401) {
    return {
      message: 'Your administrator session has expired or is no longer valid. Please sign in again.',
      status: 401,
      kind: 'auth',
    };
  }

  if (normalized.status === 403) {
    return {
      message: 'Access denied. Administrator (superadmin) permission is required.',
      status: 403,
      kind: 'auth',
    };
  }

  if (normalized.status === 429) {
    return {
      message: 'Too many requests. Please wait a moment and try again.',
      status: 429,
      kind: 'generic',
    };
  }

  if (normalized.status !== null && normalized.status >= 500) {
    return {
      message: `Unable to load ${resourceLabel} due to a server error. Please retry shortly.`,
      status: normalized.status,
      kind: 'server',
    };
  }

  return {
    message: normalized.message || `Unable to load ${resourceLabel} right now.`,
    status: normalized.status,
    kind: 'generic',
  };
}

/**
 * Fetch pending recruiter profiles (verification_status == 0).
 * Never substitutes mock records; never persists data in browser storage.
 */
export async function fetchPendingRecruiters(
  signal?: AbortSignal
): Promise<AdminPendingRecruiter[]> {
  const response = await api.get('/admin/pending-recruiters', { signal });
  const parsed = parsePendingRecruitersResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Fetch currently verified (approved) recruiter profiles (verification_status == 1).
 * Read-only directory; pending and rejected profiles are excluded by the backend.
 */
export async function fetchCurrentRecruiters(
  signal?: AbortSignal
): Promise<AdminCurrentRecruiter[]> {
  const response = await api.get('/admin/recruiters', { signal });
  const parsed = parseCurrentRecruitersResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Submit an explicit approval or rejection for a pending recruiter profile.
 * Requires a valid opaque rv1. review_revision captured when opening the review.
 * Never falls back to a revision-less request and never retries automatically.
 */
export async function submitRecruiterReviewDecision(params: {
  recruiterId: number;
  action: AdminRecruiterAction;
  reviewRevision: string | null;
}): Promise<AdminRecruiterMutationResult> {
  if (
    !Number.isSafeInteger(params.recruiterId) ||
    params.recruiterId <= 0
  ) {
    throw new AdminResponseError('invalid', 'Invalid recruiter identifier.');
  }

  const validRevision = normalizeRecruiterReviewRevision(params.reviewRevision);
  if (!validRevision) {
    throw new Error(
      'Missing or invalid review revision. Refresh the pending list before submitting a decision.'
    );
  }

  const path =
    params.action === 'approve'
      ? `/admin/approve-recruiter/${params.recruiterId}`
      : `/admin/reject-recruiter/${params.recruiterId}`;

  const response = await api.put(path, { review_revision: validRevision });
  const fallback =
    params.action === 'approve' ? 'Recruiter approved successfully.' : 'Recruiter rejected.';
  const parsed = parseRecruiterMutationResponse(response.data, fallback);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

export function approvePendingRecruiter(
  recruiterId: number,
  reviewRevision: string | null
): Promise<AdminRecruiterMutationResult> {
  return submitRecruiterReviewDecision({
    recruiterId,
    action: 'approve',
    reviewRevision,
  });
}

export function rejectPendingRecruiter(
  recruiterId: number,
  reviewRevision: string | null
): Promise<AdminRecruiterMutationResult> {
  return submitRecruiterReviewDecision({
    recruiterId,
    action: 'reject',
    reviewRevision,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 8B-4: Job Approvals service functions
// ─────────────────────────────────────────────────────────────────────────────

export interface FormattedJobMutationError {
  kind: AdminMutationErrorKind;
  status: number | null;
  message: string;
  requiresRefresh: boolean;
  lockRecord: boolean;
}

export function formatJobMutationError(
  error: unknown,
  action: AdminJobAction
): FormattedJobMutationError {
  const verb = action === 'approve' ? 'approval' : 'rejection';

  if (error instanceof AdminResponseError) {
    return {
      kind: 'uncertain',
      status: null,
      message: `The server returned an unexpected response after the job ${verb} request. The final outcome could not be confirmed; refresh the pending list before taking another action.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (isAdminRequestAborted(error)) {
    return {
      kind: 'uncertain',
      status: null,
      message: `The job ${verb} request was interrupted before confirmation was received. Refresh the pending list to verify the current status.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  const normalized = normalizeApiError(error, 'generic');

  if (normalized.isNetworkError || normalized.isTimeout) {
    return {
      kind: 'uncertain',
      status: null,
      message: `Network error or timeout while submitting the job ${verb}. The server may or may not have saved this decision. Refresh the list to confirm before retrying.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 401) {
    return {
      kind: 'auth',
      status: 401,
      message: 'Your administrator session has expired or is no longer valid. Please sign in again.',
      requiresRefresh: false,
      lockRecord: true,
    };
  }

  if (normalized.status === 403) {
    return {
      kind: 'auth',
      status: 403,
      message: 'Access denied. Administrator (superadmin) permission is required.',
      requiresRefresh: false,
      lockRecord: true,
    };
  }

  if (normalized.status === 404) {
    return {
      kind: 'not_found',
      status: 404,
      message: 'This job posting is no longer available. Refreshing the pending list.',
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 409) {
    const rawDetail =
      typeof error === 'object' &&
      error !== null &&
      'response' in error &&
      typeof (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail ===
        'string'
        ? (error as { response: { data: { detail: string } } }).response.data.detail.trim()
        : '';
    const safeDetail =
      rawDetail.length > 0 && rawDetail.length <= 280
        ? sanitizeMutationMessage(rawDetail)
        : '';
    return {
      kind: 'conflict',
      status: 409,
      message:
        safeDetail ||
        'Job details, recruiter verification status, deadline, or job status changed after you opened this review. Refresh the pending list and review the latest details before deciding.',
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 400) {
    return {
      kind: 'invalid_revision',
      status: 400,
      message:
        'The job review revision was rejected as invalid. Refresh the pending list to load a current record before reviewing again.',
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 422) {
    return {
      kind: 'validation',
      status: 422,
      message: sanitizeMutationMessage(
        normalized.message ||
          'The job review request failed validation. Refresh the pending list and try again.'
      ),
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  if (normalized.status === 429) {
    return {
      kind: 'rate_limit',
      status: 429,
      message: 'Too many requests. Please wait a moment before trying again.',
      requiresRefresh: false,
      lockRecord: false,
    };
  }

  if (normalized.status !== null && normalized.status >= 500) {
    return {
      kind: 'uncertain',
      status: normalized.status,
      message: `A server error occurred during the job ${verb}. The final outcome could not be confirmed; refresh the list before taking another action.`,
      requiresRefresh: true,
      lockRecord: true,
    };
  }

  return {
    kind: 'uncertain',
    status: normalized.status,
    message: sanitizeMutationMessage(
      normalized.message ||
        `Unable to confirm the job ${verb} outcome. Refresh the list before taking another action.`
    ),
    requiresRefresh: true,
    lockRecord: true,
  };
}

/**
 * Fetch all pending job postings (status == 0), including expired jobs and
 * jobs from unverified recruiters so administrators can review and reject them.
 */
export async function fetchPendingJobs(signal?: AbortSignal): Promise<AdminPendingJob[]> {
  const response = await api.get('/admin/pending-jobs', { signal });
  const parsed = parsePendingJobsResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

/**
 * Submit an explicit approval or rejection for a pending job posting.
 * Requires a valid opaque jv1. review_revision captured when opening the review.
 * Never accepts rv1. recruiter tokens, never falls back without a revision, and never retries.
 */
export async function submitJobReviewDecision(params: {
  jobId: number;
  action: AdminJobAction;
  reviewRevision: string | null;
}): Promise<AdminJobMutationResult> {
  if (!Number.isSafeInteger(params.jobId) || params.jobId <= 0) {
    throw new AdminResponseError('invalid', 'Invalid job identifier.');
  }

  const validRevision = normalizeJobReviewRevision(params.reviewRevision);
  if (!validRevision) {
    throw new Error(
      'Missing or invalid job review revision. Refresh the pending jobs list before submitting a decision.'
    );
  }

  const path =
    params.action === 'approve'
      ? `/admin/approve-job/${params.jobId}`
      : `/admin/reject-job/${params.jobId}`;

  const response = await api.put(path, { review_revision: validRevision });
  const fallback =
    params.action === 'approve' ? 'Job approved successfully.' : 'Job rejected.';
  const parsed = parseJobMutationResponse(response.data, fallback);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

export function approvePendingJob(
  jobId: number,
  reviewRevision: string | null
): Promise<AdminJobMutationResult> {
  return submitJobReviewDecision({ jobId, action: 'approve', reviewRevision });
}

export function rejectPendingJob(
  jobId: number,
  reviewRevision: string | null
): Promise<AdminJobMutationResult> {
  return submitJobReviewDecision({ jobId, action: 'reject', reviewRevision });
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 8B-5: Read-only User Account Directory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Fetch read-only directory of non-superadmin user accounts from GET /admin/users.
 * Never substitutes mock records; never persists records in browser storage;
 * strips the legacy hardcoded `status: "Active"` and any unexpected sensitive fields.
 */
export async function fetchAdminUsers(
  signal?: AbortSignal
): Promise<AdminUserDirectoryRecord[]> {
  const response = await api.get('/admin/users', { signal });
  const parsed = parseAdminUsersResponse(response.data);
  if (parsed.status === 'invalid') {
    throw new AdminResponseError('invalid', parsed.reason);
  }
  return parsed.data;
}

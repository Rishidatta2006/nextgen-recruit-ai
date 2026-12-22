import axios from 'axios';
import api from './api.ts';
import { normalizeApiError } from './apiErrors.ts';
import {
  parseCreateJobResponse,
  parseInterviewRescheduleResponse,
  parseInterviewResultResponse,
  parseInterviewScheduleResponse,
  parseRecruiterAiDecisionResponse,
  parseRecruiterAiDetailResponse,
  parseRecruiterAiSessionsResponse,
  parseRecruiterApplicantsResponse,
  parseRecruiterDashboardResponse,
  parseRecruiterDecisionResponse,
  parseRecruiterInterviewsResponse,
  parseRecruiterJobsResponse,
  parseRecruiterProfileMutationResponse,
  parseRecruiterProfileResponse,
  type JobCreatePayload,
  type JobCreateResult,
  type RecruiterAiDecisionResult,
  type RecruiterAiInterviewDetail,
  type RecruiterAiInterviewSessionItem,
  type RecruiterApplicantFilter,
  type RecruiterApplicantsData,
  type RecruiterDashboardData,
  type RecruiterDecisionResult,
  type RecruiterInterviewRecord,
  type RecruiterInterviewReschedulePayload,
  type RecruiterInterviewRescheduleResult,
  type RecruiterInterviewResultPayload,
  type RecruiterInterviewResultResponse,
  type RecruiterInterviewSchedulePayload,
  type RecruiterInterviewScheduleResult,
  type RecruiterJobSummaryRecord,
  type RecruiterPreInterviewDecision,
  type RecruiterProfileCreatePayload,
  type RecruiterProfileMutationResult,
  type RecruiterProfileRecord,
  type RecruiterProfileUpdatePayload,
} from '../types/recruiter.ts';

export function isRequestAborted(error: unknown): boolean {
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

export function isProfileAlreadyExistsError(error: unknown): boolean {
  if (!axios.isAxiosError(error) || error.response?.status !== 400) return false;
  const detail = (error.response.data as { detail?: unknown } | undefined)?.detail;
  return typeof detail === 'string' && detail.toLowerCase().includes('profile already exists');
}

export function formatRecruiterApiError(
  error: unknown,
  context:
    | 'dashboard'
    | 'profile_load'
    | 'profile_save'
    | 'jobs_load'
    | 'job_create'
    | 'applicants_load'
    | 'interviews_load'
    | 'decision_mutation'
    | 'interview_schedule'
    | 'interview_reschedule'
    | 'interview_result' = 'dashboard'
): {
  message: string;
  fieldErrors: Record<string, string>;
  status: number | null;
  isUncertainOutcome?: boolean;
  isConflict?: boolean;
} {
  const normalized = normalizeApiError(error, 'generic');

  const isMutationContext =
    context === 'profile_save' ||
    context === 'job_create' ||
    context === 'decision_mutation' ||
    context === 'interview_schedule' ||
    context === 'interview_reschedule' ||
    context === 'interview_result';

  if (
    isMutationContext &&
    (normalized.isNetworkError || normalized.isTimeout)
  ) {
    return {
      message:
        context === 'job_create'
          ? 'The connection was interrupted before confirmation arrived. This job may already have been submitted—check Manage Jobs before submitting again.'
          : 'The connection was interrupted before confirmation arrived. This action may already have been recorded—refresh and inspect the current status before submitting again.',
      fieldErrors: {},
      status: null,
      isUncertainOutcome: true,
    };
  }

  if (isMutationContext && normalized.status !== null && normalized.status >= 500) {
    return {
      message:
        context === 'job_create'
          ? 'The server returned an error and could not confirm whether this job was saved. Check Manage Jobs before submitting again.'
          : 'The server returned an error and could not confirm whether this action was saved. Refresh and inspect the current status before trying again.',
      fieldErrors: {},
      status: normalized.status,
      isUncertainOutcome: true,
    };
  }

  if (context === 'job_create' && normalized.status === 403) {
    return {
      message:
        'Your company profile must be verified before you can submit new job postings.',
      fieldErrors: {},
      status: 403,
    };
  }

  if (normalized.status === 404) {
    if (context === 'profile_save') {
      return {
        message: 'Your company profile could not be found. Refreshing the latest status may help.',
        fieldErrors: {},
        status: 404,
      };
    }
    if (context === 'applicants_load') {
      return {
        message: 'This job posting was not found or does not belong to your account.',
        fieldErrors: {},
        status: 404,
      };
    }
    if (context === 'interview_reschedule' || context === 'interview_result') {
      return {
        message: 'No matching interview record was found for this application. Refresh to inspect the latest status.',
        fieldErrors: {},
        status: 404,
      };
    }
    return {
      message: 'The requested recruiter resource could not be found.',
      fieldErrors: {},
      status: 404,
    };
  }

  if (normalized.status === 409) {
    const isWorkflowMutation =
      context === 'decision_mutation' ||
      context === 'interview_schedule' ||
      context === 'interview_reschedule' ||
      context === 'interview_result';
    return {
      message: isWorkflowMutation
        ? 'The application or interview state changed since this page loaded. Refreshing the latest status—no action was replayed.'
        : 'This update conflicted with a newer change. Refresh and review before trying again.',
      fieldErrors: {},
      status: 409,
      isConflict: true,
    };
  }

  if (normalized.status === 400) {
    if (context === 'interview_schedule' || context === 'interview_reschedule') {
      return {
        message: 'Please provide a valid date and time in YYYY-MM-DD HH:MM format.',
        fieldErrors: {},
        status: 400,
      };
    }
    if (context === 'profile_save') {
      return {
        message: isProfileAlreadyExistsError(error)
          ? 'A company profile already exists for this account. Loading the latest record.'
          : 'Please review the company details and try again.',
        fieldErrors: {},
        status: 400,
      };
    }
    if (context === 'job_create') {
      const detail =
        axios.isAxiosError(error) &&
        typeof (error.response?.data as { detail?: unknown } | undefined)?.detail === 'string'
          ? String((error.response?.data as { detail: string }).detail).toLowerCase()
          : '';
      if (detail.includes('deadline')) {
        return {
          message: 'Application deadline cannot be in the past.',
          fieldErrors: { lastDate: 'Application deadline cannot be in the past.' },
          status: 400,
        };
      }
      if (detail.includes('last_date')) {
        return {
          message: 'Enter a valid deadline date in YYYY-MM-DD format.',
          fieldErrors: { lastDate: 'Enter a valid deadline date in YYYY-MM-DD format.' },
          status: 400,
        };
      }
      if (detail.includes('company profile')) {
        return {
          message: 'Create your company profile before submitting a job posting.',
          fieldErrors: {},
          status: 400,
        };
      }
      return {
        message: 'Please review the job details and try again.',
        fieldErrors: {},
        status: 400,
      };
    }
    return {
      message: 'The request could not be completed. Please review your input and try again.',
      fieldErrors: {},
      status: 400,
    };
  }

  if (normalized.status === 422) {
    const mappedFields: Record<string, string> = {};
    for (const [key, msg] of Object.entries(normalized.fieldErrors)) {
      if (key === 'company_name') mappedFields.companyName = msg;
      else if (key === 'company_email') mappedFields.companyEmail = msg;
      else if (key === 'company_size') mappedFields.companySize = msg;
      else if (key === 'required_skills') mappedFields.skills = msg;
      else if (key === 'required_skill_level') mappedFields.requiredSkillLevel = msg;
      else if (key === 'experience_required') mappedFields.experienceRequired = msg;
      else if (key === 'job_type') mappedFields.jobType = msg;
      else if (key === 'last_date') mappedFields.lastDate = msg;
      else mappedFields[key] = msg;
    }
    return {
      message: normalized.message,
      fieldErrors: mappedFields,
      status: 422,
    };
  }

  return {
    message: normalized.message,
    fieldErrors: normalized.fieldErrors,
    status: normalized.status,
  };
}

export async function fetchRecruiterDashboard(
  signal?: AbortSignal
): Promise<RecruiterDashboardData> {
  const response = await api.get('/recruiter/dashboard', { signal });
  const parsed = parseRecruiterDashboardResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected dashboard response from server.');
  }
  return parsed;
}

export async function fetchRecruiterProfile(
  signal?: AbortSignal
): Promise<RecruiterProfileRecord | null> {
  const response = await api.get('/recruiter/profile', { signal });
  const parsed = parseRecruiterProfileResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected company profile response from server.');
  }
  return parsed.profile;
}

export async function createRecruiterProfile(
  payload: RecruiterProfileCreatePayload
): Promise<RecruiterProfileMutationResult> {
  const response = await api.post('/recruiter/profile', payload);
  const parsed = parseRecruiterProfileMutationResponse(
    response.data,
    'Company profile submitted for admin verification.'
  );
  if (!parsed) {
    throw new Error('Unexpected company profile creation response from server.');
  }
  return parsed;
}

export async function updateRecruiterProfile(
  payload: RecruiterProfileUpdatePayload
): Promise<RecruiterProfileMutationResult> {
  const response = await api.put('/recruiter/profile', payload);
  const parsed = parseRecruiterProfileMutationResponse(
    response.data,
    'Company profile updated.'
  );
  if (!parsed) {
    throw new Error('Unexpected company profile update response from server.');
  }
  return parsed;
}

export async function fetchRecruiterJobs(
  signal?: AbortSignal
): Promise<RecruiterJobSummaryRecord[]> {
  const response = await api.get('/recruiter/jobs', { signal });
  const parsed = parseRecruiterJobsResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected jobs response from server.');
  }
  return parsed;
}

export async function createJob(payload: JobCreatePayload): Promise<JobCreateResult> {
  const response = await api.post('/jobs/', payload);
  const parsed = parseCreateJobResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected job creation response from server.');
  }
  return parsed;
}

export async function fetchRecruiterApplicants(
  jobId: number,
  filter: RecruiterApplicantFilter = 'all',
  signal?: AbortSignal
): Promise<RecruiterApplicantsData> {
  const response = await api.get(`/recruiter/applicants/${jobId}`, {
    params: { filter },
    signal,
  });
  const parsed = parseRecruiterApplicantsResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected applicants response from server.');
  }
  return parsed;
}

/**
 * Authoritative read for recruiter-owned interview records (active & historical).
 * Never calls legacy monitoring or AI interview endpoints.
 */
export async function fetchRecruiterInterviews(
  signal?: AbortSignal
): Promise<RecruiterInterviewRecord[]> {
  const response = await api.get('/recruiter/interviews', { signal });
  const parsed = parseRecruiterInterviewsResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected interviews response from server.');
  }
  return parsed;
}

/**
 * Authoritative pre-interview decision mutation: POST /recruiter/decision/{application_id}.
 * Records either an interview invitation ('interview') or terminal rejection ('reject').
 * Never retried automatically.
 */
export async function submitRecruiterDecision(
  applicationId: number,
  decision: RecruiterPreInterviewDecision
): Promise<RecruiterDecisionResult> {
  const response = await api.post(`/recruiter/decision/${applicationId}`, { decision });
  const parsed = parseRecruiterDecisionResponse(response.data, decision);
  if (!parsed) {
    throw new Error('Unexpected recruiter decision response from server.');
  }
  return parsed;
}

/**
 * Authoritative interview scheduling mutation: POST /interview/schedule/{application_id}.
 * Expects naive 'YYYY-MM-DD HH:MM'. Never retried automatically.
 */
export async function scheduleInterview(
  applicationId: number,
  payload: RecruiterInterviewSchedulePayload
): Promise<RecruiterInterviewScheduleResult> {
  const body: { scheduled_time: string; notes?: string } = {
    scheduled_time: payload.scheduled_time,
  };
  if (typeof payload.notes === 'string' && payload.notes.trim().length > 0) {
    body.notes = payload.notes.trim();
  }
  const response = await api.post(`/interview/schedule/${applicationId}`, body);
  const parsed = parseInterviewScheduleResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected interview scheduling response from server.');
  }
  return parsed;
}

/**
 * Authoritative interview rescheduling mutation: POST /recruiter/interview/reschedule.
 * Expects naive 'YYYY-MM-DD HH:MM'. Never retried automatically.
 */
export async function rescheduleInterview(
  payload: RecruiterInterviewReschedulePayload
): Promise<RecruiterInterviewRescheduleResult> {
  const response = await api.post('/recruiter/interview/reschedule', {
    application_id: payload.application_id,
    expected_interview_id: payload.expected_interview_id,
    expected_scheduled_time: payload.expected_scheduled_time,
    scheduled_time: payload.scheduled_time,
  });
  const parsed = parseInterviewRescheduleResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected interview rescheduling response from server.');
  }
  return parsed;
}

/**
 * Authoritative post-interview final decision mutation: POST /interview/result/{application_id}.
 * Terminal ('selected' | 'rejected'). Never retried automatically.
 */
export async function submitInterviewResult(
  applicationId: number,
  payload: RecruiterInterviewResultPayload
): Promise<RecruiterInterviewResultResponse> {
  const response = await api.post(`/interview/result/${applicationId}`, {
    decision: payload.decision,
  });
  const parsed = parseInterviewResultResponse(response.data, payload.decision);
  if (!parsed) {
    throw new Error('Unexpected interview result response from server.');
  }
  return parsed;
}

/**
 * Authorized recruiter list of completed/terminated text AI interview sessions for a job.
 */
export async function fetchRecruiterAiSessions(
  jobId: number,
  signal?: AbortSignal
): Promise<RecruiterAiInterviewSessionItem[]> {
  const response = await api.get('/ai-interview/recruiter/sessions', {
    params: { job_id: jobId },
    signal,
  });
  const parsed = parseRecruiterAiSessionsResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected AI interview sessions response from server.');
  }
  return parsed;
}

/**
 * Authorized sanitized text AI interview transcript & evaluation-availability detail.
 */
export async function fetchRecruiterAiDetail(
  sessionId: number,
  signal?: AbortSignal
): Promise<RecruiterAiInterviewDetail> {
  const response = await api.get(`/ai-interview/recruiter/session/${sessionId}/decision-detail`, {
    signal,
  });
  const parsed = parseRecruiterAiDetailResponse(response.data);
  if (!parsed) {
    throw new Error('Unexpected AI interview detail response from server.');
  }
  return parsed;
}

/**
 * Authoritative terminal human decision on a completed text AI interview session.
 * Protected server-side by canonical locks, first-writer-wins, and AuditLog. Never retried.
 */
export async function submitRecruiterAiDecision(
  sessionId: number,
  decision: 'selected' | 'rejected'
): Promise<RecruiterAiDecisionResult> {
  const formData = new FormData();
  formData.append('decision', decision);
  const response = await api.post(
    `/ai-interview/recruiter/session/${sessionId}/decision`,
    formData
  );
  const parsed = parseRecruiterAiDecisionResponse(response.data, decision);
  if (!parsed) {
    throw new Error('Unexpected AI interview decision response from server.');
  }
  return parsed;
}

export async function closeRecruiterJob(jobId: number): Promise<void> {
  await api.put(`/recruiter/jobs/${jobId}/close`);
}

export async function downloadCandidateResume(applicationId: number): Promise<void> {
  const response = await api.get(`/recruiter/applications/${applicationId}/resume`, {
    responseType: 'blob',
  });
  const blobUrl = window.URL.createObjectURL(
    new Blob([response.data], { type: 'application/pdf' })
  );
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `application_${applicationId}_resume.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.URL.revokeObjectURL(blobUrl);
  }
}

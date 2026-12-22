import api from './api';
import {
  parseApplicantApplicationsResponse,
  parseApplicantDashboardResponse,
  parseApplicantInterviewsResponse,
  parseApplicantProfileResponse,
  parseApplyJobResponse,
  parseApprovedJobsResponse,
  parseRejectionFeedbackResponse,
  parseResumeUploadResponse,
  type ApplicantApplicationRecord,
  type ApplicantDashboardData,
  type ApplicantInterviewRecord,
  type ApplicantProfileCreatePayload,
  type ApplicantProfileRecord,
  type ApplicantProfileUpdatePayload,
  type ApprovedJobRecord,
  type RejectionFeedbackRecord,
} from '../types/applicant';

export const LIVE_MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB

export function validatePdfResumeFile(file: File): string | null {
  const dotIndex = file.name.lastIndexOf('.');
  const ext = dotIndex >= 0 ? file.name.slice(dotIndex).toLowerCase() : '';
  if (ext !== '.pdf') {
    return 'Only PDF files (.pdf) are supported.';
  }
  if (file.size === 0) {
    return 'The selected PDF file is empty.';
  }
  if (file.size > LIVE_MAX_RESUME_SIZE_BYTES) {
    return 'File exceeds the 5 MB maximum upload limit.';
  }
  return null;
}

export async function fetchApplicantDashboard(signal?: AbortSignal): Promise<ApplicantDashboardData> {
  const response = await api.get('/applicant/dashboard', { signal });
  const parsed = parseApplicantDashboardResponse(response.data);
  if (!parsed) throw new Error('Unexpected dashboard response from server.');
  return parsed;
}

export async function fetchApplicantProfile(signal?: AbortSignal): Promise<ApplicantProfileRecord | null> {
  const response = await api.get('/applicant/profile', { signal });
  const parsed = parseApplicantProfileResponse(response.data);
  if (!parsed) throw new Error('Unexpected profile response from server.');
  return parsed.profile;
}

export async function createApplicantProfile(
  payload: ApplicantProfileCreatePayload
): Promise<string> {
  const response = await api.post('/applicant/profile', payload);
  if (response.data?.success !== true) {
    throw new Error('Unexpected profile creation response from server.');
  }
  return typeof response.data.message === 'string' && response.data.message.trim()
    ? response.data.message
    : 'Applicant profile created successfully.';
}

export async function updateApplicantProfile(
  payload: ApplicantProfileUpdatePayload
): Promise<string> {
  const response = await api.put('/applicant/profile', payload);
  if (response.data?.success !== true) {
    throw new Error('Unexpected profile update response from server.');
  }
  return typeof response.data.message === 'string' && response.data.message.trim()
    ? response.data.message
    : 'Profile updated successfully.';
}

export async function uploadApplicantResume(file: File): Promise<string> {
  const validationError = validatePdfResumeFile(file);
  if (validationError) {
    throw new Error(validationError);
  }
  const formData = new FormData();
  formData.append('file', file);
  const response = await api.post('/applicant/upload-resume', formData);
  const parsed = parseResumeUploadResponse(response.data);
  if (!parsed) throw new Error('Unexpected resume upload response from server.');
  return parsed.message;
}

export async function downloadOwnResume(): Promise<void> {
  const response = await api.get('/applicant/resume', { responseType: 'blob' });
  const blobUrl = window.URL.createObjectURL(
    new Blob([response.data], { type: 'application/pdf' })
  );
  try {
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = 'my_resume.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    window.URL.revokeObjectURL(blobUrl);
  }
}

export async function fetchApprovedJobs(signal?: AbortSignal): Promise<ApprovedJobRecord[]> {
  const response = await api.get('/jobs/approved', { signal });
  const parsed = parseApprovedJobsResponse(response.data);
  if (!parsed) throw new Error('Unexpected jobs response from server.');
  return parsed;
}

export async function applyForJob(
  jobId: number
): Promise<{ application_id: number; message: string }> {
  const response = await api.post(`/applicant/apply/${jobId}`);
  const parsed = parseApplyJobResponse(response.data);
  if (!parsed) throw new Error('Unexpected application submission response from server.');
  return parsed;
}

export async function fetchApplicantApplications(
  signal?: AbortSignal
): Promise<ApplicantApplicationRecord[]> {
  const response = await api.get('/applicant/applications', { signal });
  const parsed = parseApplicantApplicationsResponse(response.data);
  if (!parsed) throw new Error('Unexpected applications response from server.');
  return parsed;
}

export async function fetchApplicantInterviews(
  signal?: AbortSignal
): Promise<ApplicantInterviewRecord[]> {
  const response = await api.get('/applicant/interviews', { signal });
  const parsed = parseApplicantInterviewsResponse(response.data);
  if (!parsed) throw new Error('Unexpected interviews response from server.');
  return parsed;
}

export async function fetchApplicantInterviewsWithMeta(
  signal?: AbortSignal
): Promise<{ interviews: ApplicantInterviewRecord[]; interviewTimezone: string | null }> {
  const response = await api.get('/applicant/interviews', { signal });
  const parsed = parseApplicantInterviewsResponse(response.data);
  if (!parsed) throw new Error('Unexpected interviews response from server.');
  const rawTz =
    response.data &&
    typeof response.data === 'object' &&
    'interview_timezone' in response.data
      ? (response.data as { interview_timezone?: unknown }).interview_timezone
      : null;
  const interviewTimezone =
    typeof rawTz === 'string' && rawTz.trim().length > 0 ? rawTz.trim() : null;
  return { interviews: parsed, interviewTimezone };
}

export async function fetchRejectionFeedback(
  applicationId: number,
  signal?: AbortSignal
): Promise<RejectionFeedbackRecord> {
  const response = await api.get(
    `/applicant/application/${applicationId}/rejection-feedback`,
    { signal }
  );
  const parsed = parseRejectionFeedbackResponse(response.data);
  if (!parsed) throw new Error('Unexpected rejection feedback response from server.');
  return parsed;
}

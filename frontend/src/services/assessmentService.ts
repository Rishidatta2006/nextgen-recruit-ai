import axios from 'axios';
import api from './api';
import { normalizeApiError } from './apiErrors';
import {
  classifyAssessmentHttpError,
  parseAiInterviewFinishResponse,
  parseAiInterviewFullSummaryResponse,
  parseAiInterviewStartResponse,
  parseAiInterviewStatusResponse,
  parseAiInterviewSubmitResponse,
  parseAssessmentAvailabilityResponse,
  parseCodingQuestionResponse,
  parseExamCodeSubmitResponse,
  parseExamResultResponse,
  parseExamSessionResponse,
  parseExamStartResponse,
  parseMyAiInterviewsResponse,
  parseRunCodeResponse,
  UNAVAILABLE_ASSESSMENT_AVAILABILITY,
  type AiInterviewFinishData,
  type AiInterviewFullSummaryData,
  type AiInterviewSessionListItem,
  type AiInterviewStartData,
  type AiInterviewStatusData,
  type AiInterviewSubmitData,
  type AssessmentApiError,
  type AssessmentAvailability,
  type CodingQuestionData,
  type ExamCodeSubmitData,
  type ExamResultData,
  type ExamSessionData,
  type ExamStartData,
  type ExamSubmitAnswerItem,
  type RunCodeResultData,
} from '../types/assessment';

export function extractAssessmentError(error: unknown): AssessmentApiError {
  if (axios.isAxiosError(error)) {
    const normalized = normalizeApiError(error, 'generic');
    const data = error.response?.data as Record<string, unknown> | undefined;
    const rawDetail = data?.detail;
    return classifyAssessmentHttpError(normalized.status, rawDetail, {
      isNetworkError: normalized.isNetworkError,
      isTimeout: normalized.isTimeout,
      fallbackMessage: normalized.message,
    });
  }
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'An unexpected error occurred. Please try again.';
  return classifyAssessmentHttpError(null, null, { fallbackMessage: message });
}

// ── Server-driven Assessment Availability (fails closed to all false) ────────

export async function fetchAssessmentAvailability(
  signal?: AbortSignal
): Promise<AssessmentAvailability> {
  try {
    const response = await api.get('/applicant/assessment-availability', { signal });
    return parseAssessmentAvailabilityResponse(response.data) ?? UNAVAILABLE_ASSESSMENT_AVAILABILITY;
  } catch {
    return UNAVAILABLE_ASSESSMENT_AVAILABILITY;
  }
}

// ── Exam & Coding APIs (zero automatic retries on mutations) ──────────────────

export async function fetchExamSession(
  applicationId: number,
  signal?: AbortSignal
): Promise<ExamSessionData> {
  const response = await api.get(`/exam/session/${applicationId}`, { signal });
  const parsed = parseExamSessionResponse(response.data);
  if (!parsed) throw new Error('Unexpected exam session response from server.');
  return parsed;
}

export async function startExamSession(
  applicationId: number
): Promise<ExamStartData> {
  const response = await api.post(`/exam/start/${applicationId}`);
  const parsed = parseExamStartResponse(response.data);
  if (!parsed) throw new Error('Unexpected exam start response from server.');
  return parsed;
}

export async function submitExamMcq(
  examId: number,
  answers: ExamSubmitAnswerItem[]
): Promise<ExamResultData> {
  const response = await api.post(`/exam/submit/${examId}`, { answers });
  const parsed = parseExamResultResponse(response.data);
  if (!parsed) throw new Error('Unexpected exam submission response from server.');
  return parsed;
}

export async function fetchNextCodingQuestion(
  examId: number,
  signal?: AbortSignal
): Promise<CodingQuestionData> {
  const response = await api.get(`/exam/${examId}/next-question`, { signal });
  const parsed = parseCodingQuestionResponse(response.data);
  if (!parsed) throw new Error('Unexpected coding question response from server.');
  return parsed;
}

export async function runExamCode(payload: {
  exam_id: number;
  code: string;
  language: string;
  custom_input?: string;
}): Promise<RunCodeResultData> {
  const response = await api.post('/exam/run-code', payload);
  const parsed = parseRunCodeResponse(response.data);
  if (!parsed) throw new Error('Unexpected code execution response from server.');
  return parsed;
}

export async function submitExamCode(payload: {
  exam_id: number;
  question_id: number;
  code: string;
  language: string;
}): Promise<ExamCodeSubmitData> {
  const response = await api.post('/exam/submit-code', payload);
  const parsed = parseExamCodeSubmitResponse(response.data);
  if (!parsed) throw new Error('Unexpected code submission response from server.');
  return parsed;
}

// ── Text-based AI Interview APIs (no audio, no monitoring, no auto-retry) ─────

export async function fetchMyAiInterviews(
  signal?: AbortSignal
): Promise<AiInterviewSessionListItem[]> {
  const response = await api.get('/ai-interview/my-sessions', { signal });
  const parsed = parseMyAiInterviewsResponse(response.data);
  if (!parsed) throw new Error('Unexpected AI interview list response from server.');
  return parsed;
}

export async function startOrResumeAiInterview(
  applicationId: number
): Promise<AiInterviewStartData> {
  const response = await api.post('/ai-interview/start', null, {
    params: { application_id: applicationId },
  });
  const parsed = parseAiInterviewStartResponse(response.data);
  if (!parsed) throw new Error('Unexpected AI interview start response from server.');
  return parsed;
}

export async function submitAiInterviewAnswer(
  sessionId: number,
  payload: {
    response_text: string;
    question_number: number;
    question_text: string;
    time_used_s?: number;
  }
): Promise<AiInterviewSubmitData> {
  const formData = new FormData();
  formData.append('response_text', payload.response_text);
  formData.append('question_number', String(payload.question_number));
  formData.append('question_text', payload.question_text);
  if (payload.time_used_s !== undefined && Number.isFinite(payload.time_used_s)) {
    formData.append('time_used_s', String(Math.max(0, Math.floor(payload.time_used_s))));
  }
  const response = await api.post(`/ai-interview/${sessionId}/submit-answer`, formData);
  const parsed = parseAiInterviewSubmitResponse(response.data);
  if (!parsed) throw new Error('Unexpected AI interview answer response from server.');
  return parsed;
}

export async function fetchAiInterviewStatus(
  sessionId: number,
  signal?: AbortSignal
): Promise<AiInterviewStatusData> {
  const response = await api.get(`/ai-interview/${sessionId}/status`, { signal });
  const parsed = parseAiInterviewStatusResponse(response.data);
  if (!parsed) throw new Error('Unexpected AI interview status response from server.');
  return parsed;
}

export async function finishAiInterview(
  sessionId: number
): Promise<AiInterviewFinishData> {
  const response = await api.post(`/ai-interview/${sessionId}/finish`);
  const parsed = parseAiInterviewFinishResponse(response.data);
  if (!parsed) throw new Error('Unexpected AI interview finish response from server.');
  return parsed;
}

export async function fetchAiInterviewSummary(
  sessionId: number,
  signal?: AbortSignal
): Promise<AiInterviewFullSummaryData> {
  const response = await api.get(`/ai-interview/${sessionId}/summary`, { signal });
  const parsed = parseAiInterviewFullSummaryResponse(response.data);
  if (!parsed) throw new Error('Unexpected AI interview summary response from server.');
  return parsed;
}

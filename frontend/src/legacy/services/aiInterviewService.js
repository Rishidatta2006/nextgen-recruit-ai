/**
 * aiInterviewService.js — v3.0 (Enterprise)
 * --------------------------------------------
 * Axios wrapper for all AI Interview API calls.
 * Uses the shared api instance (with JWT auth interceptor).
 *
 * v3.0 additions:
 *   - submitAnswer: all new monitoring fields (copy_paste, inactivity, audio env, timer)
 *   - recordWarning: POST behavioral warning to backend
 *   - Recruiter: getRecruiterSessions with sort/filter, makeDecision, getSession
 */

import api from './api';

// ─────────────────────────────────────────────────────────────────────────────
// APPLICANT
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Start a new AI interview session from an application context.
 * Returns: { session_id, first_question, max_questions, time_allowed_s,
 *            question_difficulty, question_type, job_title, candidate_name }
 */
export const startAIInterview = (applicationId) =>
  api.post('/ai-interview/start', null, {
    params: { application_id: applicationId },
    timeout: 60_000, // pool generation via Ollama can take up to 40s
  }).then(r => r.data);


/**
 * Submit a recorded audio answer for evaluation.
 *
 * @param {number} sessionId
 * @param {Blob}   audioBlob
 * @param {object} meta — {
 *   questionText, questionNumber, questionType, questionDifficulty,
 *   timeAllowedS, timeUsedS, timeExpired,
 *   responseDelayMs, answerDurationMs,
 *   tabSwitchCount, copyPasteEvents, inactivityEvents,
 *   visualMetrics: { face_visible_percentage, looking_away_events,
 *                    face_missing_events, engagement_level,
 *                    background_noise_level, multiple_voices_detected }
 * }
 * @returns Promise<{
 *   transcript, evaluation, behavior_metrics, interview_complete,
 *   next_question, next_question_type, next_question_difficulty,
 *   next_question_time, next_question_number, questions_remaining,
 *   summary (if complete)
 * }>
 */
export const submitAnswer = (sessionId, audioBlob, meta = {}) => {
  const form = new FormData();
  form.append('audio', audioBlob, 'answer.webm');

  // Core question fields
  form.append('question_text',        meta.questionText       ?? '');
  form.append('question_number',      String(meta.questionNumber  ?? 1));
  form.append('question_type',        meta.questionType       ?? 'technical');
  form.append('question_difficulty',  meta.questionDifficulty ?? 'medium');
  form.append('time_allowed_s',       String(meta.timeAllowedS    ?? 90));
  form.append('time_used_s',          String(meta.timeUsedS       ?? 0));
  form.append('time_expired',         String(meta.timeExpired     ?? false));

  // Timing signals
  form.append('response_delay_ms',    String(meta.responseDelayMs  ?? 0));
  form.append('answer_duration_ms',   String(meta.answerDurationMs ?? 0));

  // Browser behavior signals
  form.append('tab_switch_count',     String(meta.tabSwitchCount    ?? 0));
  form.append('copy_paste_events',    String(meta.copyPasteEvents   ?? 0));
  form.append('inactivity_events',    String(meta.inactivityEvents  ?? 0));

  // Camera / visual presence signals — only append if data is available
  const vm = meta.visualMetrics;
  if (vm) {
    if (vm.face_visible_percentage != null)
      form.append('face_visible_pct',         String(vm.face_visible_percentage));
    if (vm.looking_away_events != null)
      form.append('looking_away_events',      String(vm.looking_away_events));
    if (vm.face_missing_events != null)
      form.append('face_missing_events',      String(vm.face_missing_events));
    if (vm.engagement_level != null)
      form.append('engagement_level',         String(vm.engagement_level));
    // Audio environment signals from CameraMonitor
    if (vm.background_noise_level != null)
      form.append('background_noise_level',   String(vm.background_noise_level));
    if (vm.multiple_voices_detected != null)
      form.append('multiple_voices_detected', String(vm.multiple_voices_detected));
  }

  return api.post(`/ai-interview/${sessionId}/submit-answer`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 240_000, // Whisper + Ollama pool-based eval — generous
  }).then(r => r.data);
};


/**
 * Record a behavioral warning event (tab switch, camera absence, etc.)
 * Backend auto-terminates session after 3 warnings.
 *
 * @param {number} sessionId
 * @param {string} warningType — e.g. "Tab / Window Switch", "Camera Absence"
 * @param {string} warningMessage — optional detail
 * @returns Promise<{
 *   warning_number, max_warnings, session_terminated,
 *   summary (if terminated), message
 * }>
 */
export const recordWarning = (sessionId, warningType, warningMessage = '') => {
  const form = new FormData();
  form.append('warning_type',    warningType);
  form.append('warning_message', warningMessage);
  return api.post(`/ai-interview/${sessionId}/warning`, form).then(r => r.data);
};


/**
 * Get current session status and progress.
 * @param {number} sessionId
 */
export const getSessionStatus = (sessionId) =>
  api.get(`/ai-interview/${sessionId}/status`).then(r => r.data);


/**
 * Force-complete a session (candidate early exit).
 * @param {number} sessionId
 */
export const finishSession = (sessionId) =>
  api.post(`/ai-interview/${sessionId}/finish`).then(r => r.data);


/**
 * Get the full final summary for a completed session (applicant view).
 * @param {number} sessionId
 */
export const getSessionSummary = (sessionId) =>
  api.get(`/ai-interview/${sessionId}/summary`).then(r => r.data);


/**
 * List all AI interview sessions for the current applicant.
 */
export const getMySessions = () =>
  api.get('/ai-interview/my-sessions').then(r => r.data);


// ─────────────────────────────────────────────────────────────────────────────
// RECRUITER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Get all completed AI interview sessions for this recruiter's jobs.
 * Includes trust_score, hiring_signal, and full AI assessment.
 *
 * @param {object} params — {
 *   sortBy: 'performance_score' | 'trust_score' | 'suspicious_percentage' | 'risk_level' | 'created_at',
 *   sortOrder: 'desc' | 'asc',
 *   jobId: number | null,
 *   riskFilter: 'LOW' | 'MEDIUM' | 'HIGH' | null,
 *   search: string,
 *   limit: number
 * }
 */
export const getRecruiterSessions = (params = {}) =>
  api.get('/ai-interview/recruiter/sessions', {
    params: {
      sort_by:     params.sortBy     ?? 'performance_score',
      sort_order:  params.sortOrder  ?? 'desc',
      job_id:      params.jobId      ?? undefined,
      risk_filter: params.riskFilter ?? undefined,
      search:      params.search     ?? undefined,
      limit:       params.limit      ?? 200,
    },
  }).then(r => r.data);


/**
 * Make a recruiter hire/reject decision for an AI interview session.
 * @param {number} sessionId
 * @param {'selected'|'rejected'} decision
 */
export const makeRecruiterDecision = (sessionId, decision) => {
  const form = new FormData();
  form.append('decision', decision);
  return api.post(`/ai-interview/recruiter/session/${sessionId}/decision`, form)
    .then(r => r.data);
};


/**
 * Re-run the Decision Engine on an existing completed session.
 * Useful for sessions completed before the Decision Engine was deployed.
 * @param {number} sessionId
 */
export const rerunDecisionEngine = (sessionId) =>
  api.post(`/ai-interview/recruiter/session/${sessionId}/rerun-decision`)
    .then(r => r.data);


/**
 * Get full Decision Engine breakdown for a single session.
 * Includes per-question answer details, score_breakdown, risk_triggers.
 * @param {number} sessionId
 */
export const getDecisionDetail = (sessionId) =>
  api.get(`/ai-interview/recruiter/session/${sessionId}/decision-detail`)
    .then(r => r.data);

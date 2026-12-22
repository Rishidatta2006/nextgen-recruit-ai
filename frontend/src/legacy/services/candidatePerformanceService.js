/**
 * services/candidatePerformanceService.js
 * -----------------------------------------
 * API client for the recruiter Candidate Performance dashboard.
 * Calls the /ai-interview/recruiter/* endpoints.
 */

import api from './api';

/**
 * Fetch all completed AI interview sessions for the logged-in recruiter's jobs.
 *
 * @param {Object} params
 * @param {string} [params.sortBy='performance_score']     - Sort field
 * @param {string} [params.sortOrder='desc']               - 'asc' | 'desc'
 * @param {string} [params.riskFilter]                     - 'LOW' | 'MEDIUM' | 'HIGH'
 * @param {string} [params.search]                         - Candidate name search
 * @param {number} [params.jobId]                          - Filter by job ID
 * @param {number} [params.limit=100]                      - Max results
 * @returns {Promise<Object>} { success, total, stats, sessions }
 */
export async function getRecruiterSessions({
  sortBy = 'performance_score',
  sortOrder = 'desc',
  riskFilter = null,
  search = null,
  jobId = null,
  limit = 100,
} = {}) {
  const params = new URLSearchParams();
  params.append('sort_by', sortBy);
  params.append('sort_order', sortOrder);
  if (riskFilter) params.append('risk_filter', riskFilter);
  if (search)     params.append('search', search);
  if (jobId)      params.append('job_id', jobId);
  params.append('limit', limit);

  const res = await api.get(`/ai-interview/recruiter/sessions?${params.toString()}`);
  return res.data;
}

/**
 * Mark a candidate session as 'selected' or 'rejected'.
 *
 * @param {number} sessionId   - AI interview session ID
 * @param {string} decision    - 'selected' | 'rejected'
 * @returns {Promise<Object>}  { success, session_id, decision, message }
 */
export async function recordRecruiterDecision(sessionId, decision) {
  const formData = new FormData();
  formData.append('decision', decision);

  const res = await api.post(
    `/ai-interview/recruiter/session/${sessionId}/decision`,
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return res.data;
}

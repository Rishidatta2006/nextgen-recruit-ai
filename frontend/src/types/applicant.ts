export type CanonicalApplicationStatus =
  | 'Pending'
  | 'ATS Passed'
  | 'Shortlisted'
  | 'Selected'
  | 'Rejected';

export const CANONICAL_APPLICATION_STATUSES: readonly CanonicalApplicationStatus[] = [
  'Pending',
  'ATS Passed',
  'Shortlisted',
  'Selected',
  'Rejected',
];

export interface ApplicantDashboardData {
  available_jobs: number;
  applications_submitted: number;
  shortlisted: number;
  interviews_scheduled: number;
  selected: number;
  rejected: number;
  application_status_chart: Array<{ status: string; count: number }>;
  exam_scores_chart: number[];
}

export interface ApplicantProfileRecord {
  applicant_id: number;
  education: string | null;
  skills: string;
  certifications: string | null;
  experience: string | null;
  resume_path: string | null;
}

export interface ApplicantProfileCreatePayload {
  education: string;
  skills: string;
  certifications?: string | null;
  experience: string;
}

export interface ApplicantProfileUpdatePayload {
  education?: string;
  skills?: string;
  certifications?: string | null;
  experience?: string;
}

export interface ApprovedJobRecord {
  job_id: number;
  title: string;
  company: string;
  description: string;
  required_skills: string;
  required_skill_level: string | null;
  experience_required: string | null;
  salary: string | null;
  location: string | null;
  job_type: string | null;
  last_date: string | null;
  created_at: string | null;
}

export interface ApplicantApplicationRecord {
  application_id: number;
  job_id: number;
  job_title: string;
  company: string;
  ats_score: number;
  eligibility_status: number;
  exam_score: number | null;
  status: string;
  shortlisted: boolean;
  interview_scheduled: boolean;
  rejection_reason: string | null;
  has_rejection_feedback: boolean;
  rejection_stage: string | null;
  applied_at: string | null;
}

export interface ApplicantInterviewRecord {
  application_id: number;
  interview_id: number;
  job_title: string;
  company_name: string;
  scheduled_time: string;
  meeting_link: string;
  status: string;
  decision: string | null;
}

export interface RejectionExplanation {
  rejection_stage: string;
  main_reason: string;
  detailed_reason: string;
  missing_skills: string[];
  weak_areas: string[];
  improvement_suggestions: string[];
  learning_roadmap: string[];
  resume_suggestions: string[];
  reapply_advice: string;
  candidate_friendly_message: string;
}

export interface RejectionFeedbackRecord {
  application_id: number;
  job_title: string;
  company: string;
  required_skills: string[];
  ats_score: number | null;
  exam_score: number | null;
  eligibility_status: number;
  applied_at: string | null;
  rejection_explanation: RejectionExplanation;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function parseApplicantDashboardResponse(raw: unknown): ApplicantDashboardData | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  const d = raw.data;
  if (
    !isNonNegativeInt(d.available_jobs) ||
    !isNonNegativeInt(d.applications_submitted) ||
    !isNonNegativeInt(d.shortlisted) ||
    !isNonNegativeInt(d.interviews_scheduled) ||
    !isNonNegativeInt(d.selected) ||
    !isNonNegativeInt(d.rejected) ||
    !Array.isArray(d.application_status_chart) ||
    !Array.isArray(d.exam_scores_chart)
  ) {
    return null;
  }

  const chart: Array<{ status: string; count: number }> = [];
  for (const item of d.application_status_chart) {
    if (!isRecord(item) || typeof item.status !== 'string' || !isNonNegativeInt(item.count)) {
      return null;
    }
    chart.push({ status: item.status, count: item.count });
  }

  if (!d.exam_scores_chart.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return null;
  }

  return {
    available_jobs: d.available_jobs,
    applications_submitted: d.applications_submitted,
    shortlisted: d.shortlisted,
    interviews_scheduled: d.interviews_scheduled,
    selected: d.selected,
    rejected: d.rejected,
    application_status_chart: chart,
    exam_scores_chart: d.exam_scores_chart as number[],
  };
}

export function parseApplicantProfileResponse(
  raw: unknown
): { profile: ApplicantProfileRecord | null } | null {
  if (!isRecord(raw) || raw.success !== true || !('data' in raw)) return null;
  if (raw.data === null) {
    return { profile: null };
  }
  if (!isRecord(raw.data)) return null;
  const d = raw.data;
  const education = d.education ?? null;
  const certifications = d.certifications ?? null;
  const experience = d.experience ?? null;
  const resumePath = d.resume_path ?? null;
  if (
    !isPositiveInt(d.applicant_id) ||
    !isNullableString(education) ||
    typeof d.skills !== 'string' ||
    !isNullableString(certifications) ||
    !isNullableString(experience) ||
    !isNullableString(resumePath)
  ) {
    return null;
  }
  return {
    profile: {
      applicant_id: d.applicant_id,
      education,
      skills: d.skills,
      certifications,
      experience,
      resume_path: resumePath,
    },
  };
}

export function parseApprovedJobsResponse(raw: unknown): ApprovedJobRecord[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) return null;
  const jobs: ApprovedJobRecord[] = [];
  for (const item of raw.data) {
    if (!isRecord(item)) return null;
    const skillLevel = item.required_skill_level ?? null;
    const experienceRequired = item.experience_required ?? null;
    const salary = item.salary ?? null;
    const location = item.location ?? null;
    const jobType = item.job_type ?? null;
    const lastDate = item.last_date ?? null;
    const createdAt = item.created_at ?? null;
    if (
      !isPositiveInt(item.job_id) ||
      typeof item.title !== 'string' ||
      typeof item.company !== 'string' ||
      typeof item.description !== 'string' ||
      typeof item.required_skills !== 'string' ||
      !isNullableString(skillLevel) ||
      !isNullableString(experienceRequired) ||
      !isNullableString(salary) ||
      !isNullableString(location) ||
      !isNullableString(jobType) ||
      !isNullableString(lastDate) ||
      !isNullableString(createdAt)
    ) {
      return null;
    }
    jobs.push({
      job_id: item.job_id,
      title: item.title,
      company: item.company,
      description: item.description,
      required_skills: item.required_skills,
      required_skill_level: skillLevel,
      experience_required: experienceRequired,
      salary,
      location,
      job_type: jobType,
      last_date: lastDate,
      created_at: createdAt,
    });
  }
  return jobs;
}

export function parseApplyJobResponse(raw: unknown): { application_id: number; message: string } | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  if (!isPositiveInt(raw.data.application_id)) return null;
  return {
    application_id: raw.data.application_id,
    message: typeof raw.message === 'string' && raw.message.trim() ? raw.message : 'Application submitted.',
  };
}

export function parseApplicantApplicationsResponse(raw: unknown): ApplicantApplicationRecord[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) return null;
  const rows: ApplicantApplicationRecord[] = [];
  for (const item of raw.data) {
    if (!isRecord(item)) return null;
    const examScore = item.exam_score ?? null;
    const rejectionReason = item.rejection_reason ?? null;
    const rejectionStage = item.rejection_stage ?? null;
    const appliedAt = item.applied_at ?? null;
    if (
      !isPositiveInt(item.application_id) ||
      !isPositiveInt(item.job_id) ||
      typeof item.job_title !== 'string' ||
      typeof item.company !== 'string' ||
      !isNonNegativeNumber(item.ats_score) ||
      !isNonNegativeInt(item.eligibility_status) ||
      !isNullableFiniteNumber(examScore) ||
      typeof item.status !== 'string' ||
      typeof item.shortlisted !== 'boolean' ||
      typeof item.interview_scheduled !== 'boolean' ||
      !isNullableString(rejectionReason) ||
      typeof item.has_rejection_feedback !== 'boolean' ||
      !isNullableString(rejectionStage) ||
      !isNullableString(appliedAt)
    ) {
      return null;
    }
    rows.push({
      application_id: item.application_id,
      job_id: item.job_id,
      job_title: item.job_title,
      company: item.company,
      ats_score: item.ats_score,
      eligibility_status: item.eligibility_status,
      exam_score: examScore,
      status: item.status,
      shortlisted: item.shortlisted,
      interview_scheduled: item.interview_scheduled,
      rejection_reason: rejectionReason,
      has_rejection_feedback: item.has_rejection_feedback,
      rejection_stage: rejectionStage,
      applied_at: appliedAt,
    });
  }
  return rows;
}

export function parseApplicantInterviewsResponse(raw: unknown): ApplicantInterviewRecord[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) return null;
  const list: ApplicantInterviewRecord[] = [];
  for (const item of raw.data) {
    if (!isRecord(item)) return null;
    const decision = item.decision ?? null;
    if (
      !isPositiveInt(item.application_id) ||
      !isPositiveInt(item.interview_id) ||
      typeof item.job_title !== 'string' ||
      typeof item.company_name !== 'string' ||
      typeof item.scheduled_time !== 'string' ||
      typeof item.meeting_link !== 'string' ||
      typeof item.status !== 'string' ||
      !isNullableString(decision)
    ) {
      return null;
    }
    list.push({
      application_id: item.application_id,
      interview_id: item.interview_id,
      job_title: item.job_title,
      company_name: item.company_name,
      scheduled_time: item.scheduled_time,
      meeting_link: item.meeting_link,
      status: item.status,
      decision,
    });
  }
  return list;
}

export function parseRejectionFeedbackResponse(raw: unknown): RejectionFeedbackRecord | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  const d = raw.data;
  if (!isRecord(d.rejection_explanation)) return null;
  const e = d.rejection_explanation;
  const examScore = d.exam_score ?? null;
  const atsScore = d.ats_score ?? null;
  const appliedAt = d.applied_at ?? null;
  if (
    !isPositiveInt(d.application_id) ||
    typeof d.job_title !== 'string' ||
    typeof d.company !== 'string' ||
    !isStringArray(d.required_skills) ||
    !isNullableFiniteNumber(atsScore) ||
    !isNullableFiniteNumber(examScore) ||
    !isNonNegativeInt(d.eligibility_status) ||
    !isNullableString(appliedAt) ||
    typeof e.rejection_stage !== 'string' ||
    typeof e.main_reason !== 'string' ||
    typeof e.detailed_reason !== 'string' ||
    !isStringArray(e.missing_skills ?? []) ||
    !isStringArray(e.weak_areas ?? []) ||
    !isStringArray(e.improvement_suggestions ?? []) ||
    !isStringArray(e.learning_roadmap ?? []) ||
    !isStringArray(e.resume_suggestions ?? []) ||
    typeof (e.reapply_advice ?? '') !== 'string' ||
    typeof (e.candidate_friendly_message ?? '') !== 'string'
  ) {
    return null;
  }
  return {
    application_id: d.application_id,
    job_title: d.job_title,
    company: d.company,
    required_skills: d.required_skills,
    ats_score: atsScore,
    exam_score: examScore,
    eligibility_status: d.eligibility_status,
    applied_at: appliedAt,
    rejection_explanation: {
      rejection_stage: e.rejection_stage,
      main_reason: e.main_reason,
      detailed_reason: e.detailed_reason,
      missing_skills: (e.missing_skills as string[] | undefined) ?? [],
      weak_areas: (e.weak_areas as string[] | undefined) ?? [],
      improvement_suggestions: (e.improvement_suggestions as string[] | undefined) ?? [],
      learning_roadmap: (e.learning_roadmap as string[] | undefined) ?? [],
      resume_suggestions: (e.resume_suggestions as string[] | undefined) ?? [],
      reapply_advice: (e.reapply_advice as string | undefined) ?? '',
      candidate_friendly_message: (e.candidate_friendly_message as string | undefined) ?? '',
    },
  };
}

export function parseResumeUploadResponse(raw: unknown): { message: string; uploaded: boolean } | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  if (typeof raw.data.resume_path !== 'string' || raw.data.resume_path.trim().length === 0) {
    return null;
  }
  return {
    message: typeof raw.message === 'string' && raw.message.trim() ? raw.message : 'Resume uploaded successfully.',
    uploaded: true,
  };
}

export function parseSkillsCsv(csv: string | null | undefined): string[] {
  if (!csv) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of csv.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(trimmed);
  }
  return list;
}

export function serializeSkillsCsv(skills: readonly string[]): string {
  return parseSkillsCsv(skills.join(',')).join(', ');
}

export function hasEvaluatedAtsScore(application: Pick<ApplicantApplicationRecord, 'eligibility_status'>): boolean {
  return application.eligibility_status === 1 || application.eligibility_status === 2;
}

export function isAppliedJobId(
  applications: ReadonlyArray<Pick<ApplicantApplicationRecord, 'job_id'>>,
  jobId: number
): boolean {
  return applications.some((app) => app.job_id === jobId);
}

/**
 * Date-only deadline check (YYYY-MM-DD) without timezone shift.
 * Remains open through the stated deadline date.
 */
export function isDateOnlyExpired(lastDate: string | null, todayLocal?: string): boolean {
  if (!lastDate || !/^\d{4}-\d{2}-\d{2}$/.test(lastDate)) return false;
  if (todayLocal && /^\d{4}-\d{2}-\d{2}$/.test(todayLocal)) {
    return lastDate < todayLocal;
  }
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return lastDate < `${yyyy}-${mm}-${dd}`;
}

export function formatDateOnly(lastDate: string | null): string {
  if (!lastDate) return 'No deadline';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastDate);
  if (!match) return lastDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const localDate = new Date(year, month, day);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(localDate);
}

/**
 * Formats a naive backend timestamp string honestly without silently converting to UTC.
 */
export function formatNaiveDateTime(raw: string | null): string {
  if (!raw) return 'Date unavailable';
  const cleaned = raw.replace('T', ' ').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(cleaned);
  if (!match) return raw;
  const [, yyyy, mm, dd, hh, min] = match;
  if (hh !== undefined && min !== undefined) {
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
  }
  return `${yyyy}-${mm}-${dd}`;
}

export function isNaiveDateTimeInPast(raw: string | null, now: Date = new Date()): boolean {
  if (!raw) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(raw.trim());
  if (!match) return false;
  const parsed = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? '0')
  );
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() < now.getTime();
}

export function isSafeMeetingUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export type InterviewGroup = 'active' | 'history';

export const RISK_WITHHELD_NOTICE =
  'Automated session-review explanations are withheld from display because automated signals cannot reliably evaluate integrity, trustworthiness, or character. Contact platform support if you would like a human review of your application status.';

export function isRiskRejectionStage(stage: string | null | undefined): boolean {
  if (typeof stage !== 'string') return false;
  return stage.trim().toUpperCase() === 'RISK';
}

export function getDisplayRejectionReason(
  application: Pick<ApplicantApplicationRecord, 'rejection_reason' | 'rejection_stage'>
): string | null {
  if (isRiskRejectionStage(application.rejection_stage)) {
    return RISK_WITHHELD_NOTICE;
  }
  return application.rejection_reason;
}

const FINALIZED_INTERVIEW_DECISIONS = new Set(['selected', 'rejected', 'reject']);

/**
 * Classifies an interview record as active vs historical using status,
 * optional authoritative decision from GET /applicant/interviews, and
 * optional activeApplicationIds cross-reference from GET /applicant/applications.
 */
export function classifyInterviewRecord(
  interview: ApplicantInterviewRecord,
  activeApplicationIds?: ReadonlySet<number>
): InterviewGroup {
  if (interview.status !== 'scheduled') {
    return 'history';
  }
  const normalizedDecision = interview.decision?.trim().toLowerCase() ?? '';
  if (normalizedDecision && FINALIZED_INTERVIEW_DECISIONS.has(normalizedDecision)) {
    return 'history';
  }
  if (activeApplicationIds && !activeApplicationIds.has(interview.application_id)) {
    return 'history';
  }
  return 'active';
}

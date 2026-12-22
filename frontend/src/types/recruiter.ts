export type RecruiterVerificationStatus =
  | 'pending_verification'
  | 'approved'
  | 'rejected'
  | 'unknown';

export const RECRUITER_STAGE_ORDER = [
  'Pending',
  'ATS Passed',
  'Shortlisted',
  'Selected',
  'Rejected',
] as const;

export type RecruiterStageLabel = (typeof RECRUITER_STAGE_ORDER)[number];

export interface RecruiterStageCounts {
  Pending: number;
  'ATS Passed': number;
  Shortlisted: number;
  Selected: number;
  Rejected: number;
}

export const RECRUITER_JOB_STATUS_ORDER = [
  'Pending Approval',
  'Approved',
  'Rejected',
  'Closed',
] as const;

export type RecruiterJobStatusLabel = (typeof RECRUITER_JOB_STATUS_ORDER)[number];

export interface RecruiterJobStatusCounts {
  'Pending Approval': number;
  Approved: number;
  Rejected: number;
  Closed: number;
  Unknown?: number;
}

export interface RecruiterDashboardData {
  has_profile: boolean;
  recruiter_name: string;
  total_jobs_posted: number;
  total_applicants: number;
  shortlisted_candidates: number;
  interviews_scheduled: number;
  selected_candidates: number;
  stage_counts: RecruiterStageCounts;
  job_status_counts: RecruiterJobStatusCounts;
}

export interface RecruiterProfileRecord {
  recruiter_id: number;
  company_name: string;
  company_email: string;
  company_size: string | null;
  verification_status: RecruiterVerificationStatus;
}

export interface RecruiterProfileCreatePayload {
  company_name: string;
  company_email: string;
  company_size: string | null;
}

export interface RecruiterProfileUpdatePayload {
  company_name?: string;
  company_email?: string;
  company_size?: string | null;
}

export interface RecruiterProfileMutationResult {
  message: string;
  profile: RecruiterProfileRecord;
}

export interface RecruiterJobSummaryRecord {
  job_id: number;
  title: string;
  status: string;
  total_applicants: number;
  ats_passed_applicants: number;
  qualified_applicants: number;
  location: string | null;
  job_type: string | null;
  last_date: string | null;
  created_at: string | null;
}

export const COMPANY_SIZE_OPTIONS = [
  '1-10',
  '11-50',
  '51-200',
  '201-500',
  '500+',
] as const;

const KNOWN_VERIFICATION_STATUSES = new Set<string>([
  'pending_verification',
  'approved',
  'rejected',
]);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function normalizeVerificationStatus(raw: unknown): RecruiterVerificationStatus {
  if (typeof raw !== 'string') return 'unknown';
  const cleaned = raw.trim().toLowerCase();
  return KNOWN_VERIFICATION_STATUSES.has(cleaned)
    ? (cleaned as RecruiterVerificationStatus)
    : 'unknown';
}

export function getDashboardStageTotal(counts: RecruiterStageCounts): number {
  return RECRUITER_STAGE_ORDER.reduce((sum, key) => sum + counts[key], 0);
}

export function getJobStatusTotal(counts: RecruiterJobStatusCounts): number {
  return (
    RECRUITER_JOB_STATUS_ORDER.reduce((sum, key) => sum + counts[key], 0) +
    (counts.Unknown ?? 0)
  );
}

function parseStageCounts(raw: unknown): RecruiterStageCounts | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonNegativeInt(raw.Pending) ||
    !isNonNegativeInt(raw['ATS Passed']) ||
    !isNonNegativeInt(raw.Shortlisted) ||
    !isNonNegativeInt(raw.Selected) ||
    !isNonNegativeInt(raw.Rejected)
  ) {
    return null;
  }
  return {
    Pending: raw.Pending,
    'ATS Passed': raw['ATS Passed'],
    Shortlisted: raw.Shortlisted,
    Selected: raw.Selected,
    Rejected: raw.Rejected,
  };
}

function parseJobStatusCounts(raw: unknown): RecruiterJobStatusCounts | null {
  if (!isRecord(raw)) return null;
  if (
    !isNonNegativeInt(raw['Pending Approval']) ||
    !isNonNegativeInt(raw.Approved) ||
    !isNonNegativeInt(raw.Rejected) ||
    !isNonNegativeInt(raw.Closed)
  ) {
    return null;
  }
  const counts: RecruiterJobStatusCounts = {
    'Pending Approval': raw['Pending Approval'],
    Approved: raw.Approved,
    Rejected: raw.Rejected,
    Closed: raw.Closed,
  };
  if (raw.Unknown !== undefined) {
    if (!isNonNegativeInt(raw.Unknown)) return null;
    counts.Unknown = raw.Unknown;
  }
  return counts;
}

export function parseRecruiterDashboardResponse(raw: unknown): RecruiterDashboardData | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.has_profile !== 'boolean' ||
    typeof raw.recruiter_name !== 'string' ||
    !isNonNegativeInt(raw.total_jobs_posted) ||
    !isNonNegativeInt(raw.total_applicants) ||
    !isNonNegativeInt(raw.shortlisted_candidates) ||
    !isNonNegativeInt(raw.interviews_scheduled) ||
    !isNonNegativeInt(raw.selected_candidates)
  ) {
    return null;
  }

  const stageCounts = parseStageCounts(raw.stage_counts);
  const jobStatusCounts = parseJobStatusCounts(raw.job_status_counts);
  if (!stageCounts || !jobStatusCounts) {
    return null;
  }

  if (getDashboardStageTotal(stageCounts) !== raw.total_applicants) {
    return null;
  }
  if (getJobStatusTotal(jobStatusCounts) !== raw.total_jobs_posted) {
    return null;
  }

  return {
    has_profile: raw.has_profile,
    recruiter_name: raw.recruiter_name,
    total_jobs_posted: raw.total_jobs_posted,
    total_applicants: raw.total_applicants,
    shortlisted_candidates: raw.shortlisted_candidates,
    interviews_scheduled: raw.interviews_scheduled,
    selected_candidates: raw.selected_candidates,
    stage_counts: stageCounts,
    job_status_counts: jobStatusCounts,
  };
}

function parseProfileObject(raw: unknown): RecruiterProfileRecord | null {
  if (!isRecord(raw)) return null;
  const companySize = raw.company_size ?? null;
  if (
    !isPositiveInt(raw.recruiter_id) ||
    typeof raw.company_name !== 'string' ||
    typeof raw.company_email !== 'string' ||
    !isNullableString(companySize)
  ) {
    return null;
  }
  return {
    recruiter_id: raw.recruiter_id,
    company_name: raw.company_name,
    company_email: raw.company_email,
    company_size: companySize,
    verification_status: normalizeVerificationStatus(raw.verification_status),
  };
}

export function parseRecruiterProfileResponse(
  raw: unknown
): { profile: RecruiterProfileRecord | null } | null {
  if (!isRecord(raw) || raw.success !== true || !('data' in raw)) return null;
  if (raw.data === null) {
    return { profile: null };
  }
  const profile = parseProfileObject(raw.data);
  return profile ? { profile } : null;
}

export function parseRecruiterProfileMutationResponse(
  raw: unknown,
  fallbackMessage: string
): RecruiterProfileMutationResult | null {
  if (!isRecord(raw) || raw.success !== true || !('data' in raw)) return null;
  const profile = parseProfileObject(raw.data);
  if (!profile) return null;
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : fallbackMessage;
  return { message, profile };
}

export function parseRecruiterJobsResponse(raw: unknown): RecruiterJobSummaryRecord[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) return null;
  const jobs: RecruiterJobSummaryRecord[] = [];
  for (const item of raw.data) {
    if (!isRecord(item)) return null;
    const location = item.location ?? null;
    const jobType = item.job_type ?? null;
    const lastDate = item.last_date ?? null;
    const createdAt = item.created_at ?? null;
    if (
      !isPositiveInt(item.job_id) ||
      typeof item.title !== 'string' ||
      typeof item.status !== 'string' ||
      !isNonNegativeInt(item.total_applicants) ||
      !isNonNegativeInt(item.ats_passed_applicants) ||
      !isNonNegativeInt(item.qualified_applicants) ||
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
      status: item.status,
      total_applicants: item.total_applicants,
      ats_passed_applicants: item.ats_passed_applicants,
      qualified_applicants: item.qualified_applicants,
      location,
      job_type: jobType,
      last_date: lastDate,
      created_at: createdAt,
    });
  }
  return jobs;
}

export interface VerificationStatusDisplay {
  label: string;
  toneClass: string;
}

export function getVerificationStatusDisplay(
  status: RecruiterVerificationStatus | null | undefined
): VerificationStatusDisplay {
  if (!status) {
    return { label: 'Company profile not created', toneClass: 'text-text-muted' };
  }
  switch (status) {
    case 'pending_verification':
      return { label: 'Pending verification', toneClass: 'text-text-muted' };
    case 'approved':
      return { label: 'Verified', toneClass: 'text-success' };
    case 'rejected':
      return { label: 'Verification rejected', toneClass: 'text-danger' };
    default:
      return { label: 'Status unavailable', toneClass: 'text-text-muted' };
  }
}

export interface CompanyProfileFormInput {
  companyName: string;
  companyEmail: string;
  companySize: string;
}

export interface NormalizedCompanyProfileInput {
  company_name: string;
  company_email: string;
  company_size: string | null;
}

export interface CompanyProfileValidationErrors {
  companyName?: string;
  companyEmail?: string;
  companySize?: string;
}

export function normalizeCompanyProfileInput(
  input: CompanyProfileFormInput
): NormalizedCompanyProfileInput {
  const trimmedName = input.companyName.trim();
  const trimmedEmail = input.companyEmail.trim().toLowerCase();
  const trimmedSize = input.companySize.trim();
  return {
    company_name: trimmedName,
    company_email: trimmedEmail,
    company_size: trimmedSize.length > 0 ? trimmedSize : null,
  };
}

export function validateCompanyProfileInput(
  input: CompanyProfileFormInput
): CompanyProfileValidationErrors {
  const normalized = normalizeCompanyProfileInput(input);
  const errors: CompanyProfileValidationErrors = {};

  if (!normalized.company_name) {
    errors.companyName = 'Enter the company name.';
  } else if (normalized.company_name.length < 2) {
    errors.companyName = 'Company name must be at least 2 characters.';
  } else if (normalized.company_name.length > 150) {
    errors.companyName = 'Company name must be 150 characters or fewer.';
  }

  if (!normalized.company_email) {
    errors.companyEmail = 'Enter an official company email.';
  } else if (normalized.company_email.length > 150) {
    errors.companyEmail = 'Company email must be 150 characters or fewer.';
  } else if (!EMAIL_PATTERN.test(normalized.company_email)) {
    errors.companyEmail = 'Enter a valid email address.';
  }

  if (normalized.company_size !== null && normalized.company_size.length > 50) {
    errors.companySize = 'Company size must be 50 characters or fewer.';
  }

  return errors;
}

export interface CompanyProfileChangeSummary {
  hasChanges: boolean;
  isNoOp: boolean;
  materialChanged: boolean;
  sizeChanged: boolean;
  willResetVerification: boolean;
  payload: RecruiterProfileUpdatePayload;
}

export function detectCompanyProfileChanges(
  current: RecruiterProfileRecord,
  draft: CompanyProfileFormInput
): CompanyProfileChangeSummary {
  const normalized = normalizeCompanyProfileInput(draft);
  const currentName = current.company_name.trim();
  const currentEmail = current.company_email.trim().toLowerCase();
  const currentSize = current.company_size?.trim() ? current.company_size.trim() : null;

  const nameChanged = normalized.company_name !== currentName;
  const emailChanged = normalized.company_email !== currentEmail;
  const sizeChanged = normalized.company_size !== currentSize;
  const materialChanged = nameChanged || emailChanged;
  const hasChanges = materialChanged || sizeChanged;

  const payload: RecruiterProfileUpdatePayload = {};
  if (nameChanged) payload.company_name = normalized.company_name;
  if (emailChanged) payload.company_email = normalized.company_email;
  if (sizeChanged) payload.company_size = normalized.company_size;

  const willResetVerification =
    materialChanged &&
    (current.verification_status === 'approved' || current.verification_status === 'rejected');

  return {
    hasChanges,
    isNoOp: !hasChanges,
    materialChanged,
    sizeChanged,
    willResetVerification,
    payload,
  };
}

// ── Jobs: Create, Status, Deadlines & Filtering ─────────────────────────────

export const JOB_TYPE_OPTIONS = [
  'Full-time',
  'Part-time',
  'Contract',
  'Internship',
] as const;

export type JobTypeOption = (typeof JOB_TYPE_OPTIONS)[number];

export const JOB_SKILL_LEVEL_OPTIONS = [
  'Beginner',
  'Intermediate',
  'Advanced',
] as const;

export type JobSkillLevelOption = (typeof JOB_SKILL_LEVEL_OPTIONS)[number];

export interface JobCreatePayload {
  title: string;
  description: string;
  required_skills: string;
  required_skill_level: JobSkillLevelOption;
  experience_required: string;
  salary: string | null;
  location: string | null;
  job_type: JobTypeOption;
  last_date: string | null;
}

export interface JobCreateResult {
  job_id: number;
  message: string;
}

export interface JobFormInput {
  title: string;
  description: string;
  skills: string[];
  requiredSkillLevel: string;
  experienceRequired: string;
  salary: string;
  location: string;
  jobType: string;
  lastDate: string;
}

export interface JobFormErrors {
  title?: string;
  description?: string;
  skills?: string;
  requiredSkillLevel?: string;
  experienceRequired?: string;
  salary?: string;
  location?: string;
  jobType?: string;
  lastDate?: string;
}

const KNOWN_JOB_TYPE_SET = new Set<string>(JOB_TYPE_OPTIONS);
const KNOWN_SKILL_LEVEL_SET = new Set<string>(JOB_SKILL_LEVEL_OPTIONS);
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateOnly(value: string): boolean {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function getTodayDateOnly(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isDateOnlyBeforeToday(value: string, today: string = getTodayDateOnly()): boolean {
  const trimmed = value.trim();
  if (!isValidDateOnly(trimmed) || !isValidDateOnly(today)) return false;
  return trimmed < today;
}

export function formatJobDateOnly(value: string | null): string {
  if (!value) return 'No deadline';
  const trimmed = value.trim();
  const match = DATE_ONLY_PATTERN.exec(trimmed);
  if (!match || !isValidDateOnly(trimmed)) {
    return 'Date unavailable';
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Use UTC noon so date-only strings never shift backward/forward across timezones.
  const utcDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

export function normalizeJobSkills(skills: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of skills) {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

export function addNormalizedSkill(
  current: readonly string[],
  rawValue: string
): { ok: boolean; skills: string[]; message: string } {
  const cleaned = rawValue.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { ok: false, skills: [...current], message: 'Enter a skill before adding.' };
  }
  if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    const next = normalizeJobSkills([...current, ...parts]);
    if (next.length === current.length) {
      return {
        ok: false,
        skills: [...current],
        message: 'Entered skill(s) are already added.',
      };
    }
    const addedCount = next.length - current.length;
    return {
      ok: true,
      skills: next,
      message: `Added ${addedCount} ${addedCount === 1 ? 'skill' : 'skills'}.`,
    };
  }
  const exists = current.some((s) => s.toLowerCase() === cleaned.toLowerCase());
  if (exists) {
    return { ok: false, skills: [...current], message: `"${cleaned}" is already added.` };
  }
  return { ok: true, skills: [...current, cleaned], message: `Added "${cleaned}".` };
}

export function normalizeJobCreateInput(input: JobFormInput): JobCreatePayload {
  const normalizedSkills = normalizeJobSkills(input.skills);
  const salary = input.salary.trim();
  const location = input.location.trim();
  const lastDate = input.lastDate.trim();
  const skillLevel = input.requiredSkillLevel.trim() || 'Intermediate';
  const jobType = input.jobType.trim() || 'Full-time';

  return {
    title: input.title.trim(),
    description: input.description.trim(),
    required_skills: normalizedSkills.join(', '),
    required_skill_level: skillLevel as JobSkillLevelOption,
    experience_required: input.experienceRequired.trim(),
    salary: salary.length > 0 ? salary : null,
    location: location.length > 0 ? location : null,
    job_type: jobType as JobTypeOption,
    last_date: lastDate.length > 0 ? lastDate : null,
  };
}

export function validateJobCreateInput(
  input: JobFormInput,
  today: string = getTodayDateOnly()
): JobFormErrors {
  const payload = normalizeJobCreateInput(input);
  const errors: JobFormErrors = {};

  if (!payload.title) {
    errors.title = 'Enter a job title.';
  } else if (payload.title.length < 3) {
    errors.title = 'Job title must be at least 3 characters.';
  } else if (payload.title.length > 150) {
    errors.title = 'Job title must be 150 characters or fewer.';
  }

  if (!payload.description) {
    errors.description = 'Enter a job description.';
  } else if (payload.description.length < 20) {
    errors.description = 'Job description must be at least 20 characters.';
  } else if (payload.description.length > 5000) {
    errors.description = 'Job description must be 5000 characters or fewer.';
  }

  if (!payload.required_skills) {
    errors.skills = 'Add at least one required skill.';
  } else if (payload.required_skills.length > 2000) {
    errors.skills = 'Required skills list must be 2000 characters or fewer.';
  }

  if (!KNOWN_SKILL_LEVEL_SET.has(payload.required_skill_level)) {
    errors.requiredSkillLevel = 'Select Beginner, Intermediate, or Advanced.';
  }

  if (!payload.experience_required) {
    errors.experienceRequired = 'Enter required experience.';
  } else if (payload.experience_required.length > 100) {
    errors.experienceRequired = 'Experience requirement must be 100 characters or fewer.';
  }

  if (payload.salary !== null && payload.salary.length > 100) {
    errors.salary = 'Salary must be 100 characters or fewer.';
  }

  if (payload.location !== null && payload.location.length > 150) {
    errors.location = 'Location must be 150 characters or fewer.';
  }

  if (!KNOWN_JOB_TYPE_SET.has(payload.job_type)) {
    errors.jobType = 'Select Full-time, Part-time, Contract, or Internship.';
  }

  if (payload.last_date !== null) {
    if (!isValidDateOnly(payload.last_date)) {
      errors.lastDate = 'Enter a valid date in YYYY-MM-DD format.';
    } else if (isDateOnlyBeforeToday(payload.last_date, today)) {
      errors.lastDate = 'Application deadline cannot be in the past.';
    }
  }

  return errors;
}

export function parseCreateJobResponse(raw: unknown): JobCreateResult | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  if (!isPositiveInt(raw.data.job_id)) return null;
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : 'Job posted successfully. Awaiting admin approval.';
  return {
    job_id: raw.data.job_id,
    message,
  };
}

export interface JobStatusDisplay {
  label: string;
  toneClass: string;
  isKnown: boolean;
}

export function getJobStatusDisplay(status: string | null | undefined): JobStatusDisplay {
  const cleaned = typeof status === 'string' ? status.trim() : '';
  switch (cleaned) {
    case 'Pending Approval':
      return { label: 'Pending Approval', toneClass: 'text-text-muted', isKnown: true };
    case 'Approved':
      return { label: 'Approved', toneClass: 'text-success', isKnown: true };
    case 'Rejected':
      return { label: 'Rejected', toneClass: 'text-danger', isKnown: true };
    case 'Closed':
      return { label: 'Closed', toneClass: 'text-text-muted', isKnown: true };
    default:
      return { label: 'Unknown', toneClass: 'text-text-muted', isKnown: false };
  }
}

export function isApprovedJobDeadlinePassed(
  job: Pick<RecruiterJobSummaryRecord, 'status' | 'last_date'>,
  today: string = getTodayDateOnly()
): boolean {
  if (job.status.trim() !== 'Approved' || !job.last_date) return false;
  return isDateOnlyBeforeToday(job.last_date, today);
}

export function sortRecruiterJobsDeterministically(
  jobs: readonly RecruiterJobSummaryRecord[]
): RecruiterJobSummaryRecord[] {
  const parseTimestamp = (raw: string | null): number => {
    if (!raw) return Number.NEGATIVE_INFINITY;
    const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
  };
  return [...jobs].sort((a, b) => {
    const tDiff = parseTimestamp(b.created_at) - parseTimestamp(a.created_at);
    if (tDiff !== 0) return tDiff;
    return b.job_id - a.job_id;
  });
}

export function filterAndSortRecruiterJobs(
  jobs: readonly RecruiterJobSummaryRecord[],
  filters: {
    search: string;
    statusFilter: string;
    jobTypeFilter: string;
  }
): RecruiterJobSummaryRecord[] {
  const q = filters.search.trim().toLowerCase();
  const filtered = jobs.filter((job) => {
    const matchesStatus =
      filters.statusFilter === 'All' || job.status.trim() === filters.statusFilter;
    const matchesType =
      filters.jobTypeFilter === 'All' || (job.job_type ?? '').trim() === filters.jobTypeFilter;
    const matchesSearch =
      !q ||
      job.title.toLowerCase().includes(q) ||
      (job.location ?? '').toLowerCase().includes(q) ||
      (job.job_type ?? '').toLowerCase().includes(q) ||
      job.status.toLowerCase().includes(q) ||
      String(job.job_id).includes(q);
    return matchesStatus && matchesType && matchesSearch;
  });
  return sortRecruiterJobsDeterministically(filtered);
}

// ── Applicants Pipeline & Evidence-Based Candidate Review ───────────────────

export const RECRUITER_APPLICANT_FILTERS = [
  'all',
  'all_passed',
  'qualified',
  'shortlisted',
  'interview',
] as const;

export type RecruiterApplicantFilter = (typeof RECRUITER_APPLICANT_FILTERS)[number];

export const RECRUITER_APPLICANT_FILTER_LABELS: Record<RecruiterApplicantFilter, string> = {
  all: 'All applications',
  all_passed: 'ATS passed',
  qualified: 'ATS & exam passed',
  shortlisted: 'Shortlisted',
  interview: 'Interview scheduled',
};

const APPLICANT_FILTER_SET = new Set<string>(RECRUITER_APPLICANT_FILTERS);

/**
 * Authorized, job-relevant applicant record returned by GET /recruiter/applicants/{job_id}.
 * Explicitly omits unsupported behavioral, LLM, blended, ranking, and filesystem path fields
 * even if an unexpected API response contains them.
 */
export interface RecruiterApplicantRecord {
  application_id: number;
  applicant_name: string;
  email: string | null;
  ats_score: number | null;
  eligibility_status: number;
  ats_passed: boolean;
  exam_percentage: number | null;
  exam_passed: boolean;
  exam_status: string | null;
  shortlisted: boolean;
  pipeline_stage: string;
  latest_interview_id: number | null;
  interview_scheduled: boolean;
  interview_status: string | null;
  interview_link: string | null;
  interview_time: string | null;
  interview_decision: string | null;
  recruiter_decision: string | null;
  has_resume: boolean;
  applied_at: string | null;
  test_case_score: number | null;
  coding_passed_tests: number | null;
  coding_total_tests: number | null;
  coding_status: string | null;
  coding_submissions_count: number;
}

export interface RecruiterApplicantsData {
  job_id: number;
  job_title: string;
  filter_applied: RecruiterApplicantFilter;
  ats_threshold: number;
  exam_pass_threshold: number;
  interview_timezone: string | null;
  total_shown: number;
  applicants: RecruiterApplicantRecord[];
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isNullableNonNegativeInt(value: unknown): value is number | null {
  return value === null || isNonNegativeInt(value);
}

export function parsePositiveIntParam(raw: string | null | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function parseRecruiterApplicantFilter(
  raw: string | null | undefined
): RecruiterApplicantFilter {
  if (typeof raw !== 'string') return 'all';
  const cleaned = raw.trim().toLowerCase();
  return APPLICANT_FILTER_SET.has(cleaned)
    ? (cleaned as RecruiterApplicantFilter)
    : 'all';
}

export function parseRecruiterApplicantsResponse(raw: unknown): RecruiterApplicantsData | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  const d = raw.data;

  if (
    !isPositiveInt(d.job_id) ||
    typeof d.job_title !== 'string' ||
    typeof d.filter_applied !== 'string' ||
    !APPLICANT_FILTER_SET.has(d.filter_applied) ||
    typeof d.ats_threshold !== 'number' ||
    !Number.isFinite(d.ats_threshold) ||
    typeof d.exam_pass_threshold !== 'number' ||
    !Number.isFinite(d.exam_pass_threshold) ||
    !isNonNegativeInt(d.total_shown) ||
    !Array.isArray(d.applicants)
  ) {
    return null;
  }

  const applicants: RecruiterApplicantRecord[] = [];
  for (const item of d.applicants) {
    if (!isRecord(item)) return null;
    const email = item.email ?? null;
    const atsScore = item.ats_score ?? null;
    const examPercentage = item.exam_percentage ?? null;
    const examStatus = item.exam_status ?? null;
    const latestInterviewId = item.latest_interview_id ?? null;
    const interviewStatus = item.interview_status ?? null;
    const interviewLink = item.interview_link ?? null;
    const interviewTime = item.interview_time ?? null;
    const interviewDecision = item.interview_decision ?? null;
    const recruiterDecision = item.recruiter_decision ?? null;
    const appliedAt = item.applied_at ?? null;
    const testCaseScore = item.test_case_score ?? null;
    const codingPassed = item.coding_passed_tests ?? null;
    const codingTotal = item.coding_total_tests ?? null;
    const codingStatus = item.coding_status ?? null;
    const codingCount = item.coding_submissions_count ?? 0;

    if (
      !isPositiveInt(item.application_id) ||
      typeof item.applicant_name !== 'string' ||
      !isNullableString(email) ||
      !isNullableFiniteNumber(atsScore) ||
      !isNonNegativeInt(item.eligibility_status) ||
      typeof item.ats_passed !== 'boolean' ||
      !isNullableFiniteNumber(examPercentage) ||
      typeof item.exam_passed !== 'boolean' ||
      !isNullableString(examStatus) ||
      typeof item.shortlisted !== 'boolean' ||
      typeof item.pipeline_stage !== 'string' ||
      (latestInterviewId !== null && !isPositiveInt(latestInterviewId)) ||
      typeof item.interview_scheduled !== 'boolean' ||
      !isNullableString(interviewStatus) ||
      !isNullableString(interviewLink) ||
      !isNullableString(interviewTime) ||
      !isNullableString(interviewDecision) ||
      !isNullableString(recruiterDecision) ||
      typeof item.has_resume !== 'boolean' ||
      !isNullableString(appliedAt) ||
      !isNullableFiniteNumber(testCaseScore) ||
      !isNullableNonNegativeInt(codingPassed) ||
      !isNullableNonNegativeInt(codingTotal) ||
      !isNullableString(codingStatus) ||
      !isNonNegativeInt(codingCount)
    ) {
      return null;
    }

    // Explicitly pick ONLY approved fields — drops any unexpected behavioral/AI/rank/path fields.
    applicants.push({
      application_id: item.application_id,
      applicant_name: item.applicant_name,
      email,
      ats_score: atsScore,
      eligibility_status: item.eligibility_status,
      ats_passed: item.ats_passed,
      exam_percentage: examPercentage,
      exam_passed: item.exam_passed,
      exam_status: examStatus,
      shortlisted: item.shortlisted,
      pipeline_stage: item.pipeline_stage,
      latest_interview_id: latestInterviewId === null ? null : (latestInterviewId as number),
      interview_scheduled: item.interview_scheduled,
      interview_status: interviewStatus,
      interview_link: interviewLink,
      interview_time: interviewTime,
      interview_decision: interviewDecision,
      recruiter_decision: recruiterDecision,
      has_resume: item.has_resume,
      applied_at: appliedAt,
      test_case_score: testCaseScore,
      coding_passed_tests: codingPassed,
      coding_total_tests: codingTotal,
      coding_status: codingStatus,
      coding_submissions_count: codingCount,
    });
  }

  const interviewTimezone =
    typeof d.interview_timezone === 'string' && d.interview_timezone.trim().length > 0
      ? d.interview_timezone.trim()
      : null;

  return {
    job_id: d.job_id,
    job_title: d.job_title,
    filter_applied: d.filter_applied as RecruiterApplicantFilter,
    ats_threshold: d.ats_threshold,
    exam_pass_threshold: d.exam_pass_threshold,
    interview_timezone: interviewTimezone,
    total_shown: d.total_shown,
    applicants,
  };
}

export interface ApplicantStatusDisplay {
  label: string;
  toneClass: string;
  detail: string | null;
}

/**
 * Derives restrained, non-contradictory status labels directly from canonical backend fields.
 * Never labels "selected" as a confirmed hire and distinguishes invitation vs scheduled interview.
 */
export function getApplicantStatusDisplay(
  applicant: Pick<
    RecruiterApplicantRecord,
    | 'pipeline_stage'
    | 'interview_decision'
    | 'recruiter_decision'
    | 'interview_scheduled'
    | 'interview_status'
    | 'shortlisted'
    | 'eligibility_status'
  >
): ApplicantStatusDisplay {
  const stage = applicant.pipeline_stage.trim().toLowerCase();
  const finalDecision = (applicant.interview_decision ?? '').trim().toLowerCase();
  const recDecision = (applicant.recruiter_decision ?? '').trim().toLowerCase();
  const ivStatus = (applicant.interview_status ?? '').trim().toLowerCase();

  let detail: string | null = null;
  if (applicant.interview_scheduled) {
    detail = 'Interview scheduled';
  } else if (finalDecision === '' && recDecision === 'interview') {
    detail =
      ivStatus === 'cancelled'
        ? 'Previous interview cancelled'
        : ivStatus === 'completed'
        ? 'Interview completed (decision pending)'
        : 'Interview invitation recorded';
  } else if (ivStatus === 'cancelled') {
    detail = 'Previous interview cancelled';
  } else if (ivStatus === 'completed') {
    detail = 'Interview completed';
  }

  switch (stage) {
    case 'selected':
      return {
        label: 'Selected',
        toneClass: 'text-success',
        detail: ivStatus === 'completed' ? 'Interview completed' : null,
      };
    case 'interview_rejected':
      return {
        label: 'Rejected',
        toneClass: 'text-danger',
        detail: ivStatus === 'completed' ? 'Interview completed' : null,
      };
    case 'interview_scheduled':
      return {
        label: 'Interview scheduled',
        toneClass: 'text-primary',
        detail: applicant.shortlisted ? 'Shortlisted' : null,
      };
    case 'shortlisted':
      return {
        label: 'Shortlisted',
        toneClass: 'text-primary',
        detail,
      };
    case 'exam_passed':
      return {
        label: 'Exam passed',
        toneClass: 'text-text-main',
        detail,
      };
    case 'ats_passed':
      return {
        label: 'ATS passed',
        toneClass: 'text-text-main',
        detail,
      };
    case 'ats_pending':
      return {
        label: 'Pending assessment',
        toneClass: 'text-text-muted',
        detail,
      };
    case 'ats_failed':
      return {
        label: 'Rejected (ATS)',
        toneClass: 'text-danger',
        detail: null,
      };
    default:
      return {
        label: 'Status unavailable',
        toneClass: 'text-text-muted',
        detail,
      };
  }
}

export interface EvidenceDisplay {
  valueText: string;
  stateLabel: string;
}

export function formatAtsEvidence(
  applicant: Pick<RecruiterApplicantRecord, 'ats_score' | 'eligibility_status'>,
  threshold: number
): EvidenceDisplay {
  if (applicant.eligibility_status === 0) {
    return {
      valueText: 'Not yet evaluated',
      stateLabel: 'ATS screening is pending.',
    };
  }
  if (applicant.ats_score === null) {
    return {
      valueText: 'Evaluation unavailable',
      stateLabel: 'No ATS score recorded.',
    };
  }
  const formatted = `${applicant.ats_score.toFixed(1)}%`;
  const meets = applicant.eligibility_status === 1 && applicant.ats_score >= threshold;
  return {
    valueText: formatted,
    stateLabel: meets
      ? `Meets advisory threshold (${threshold}%)`
      : `Below advisory threshold (${threshold}%)`,
  };
}

export function formatExamEvidence(
  applicant: Pick<RecruiterApplicantRecord, 'exam_percentage' | 'exam_status'>,
  passThreshold: number
): EvidenceDisplay {
  if (applicant.exam_percentage === null) {
    return {
      valueText: 'Not yet evaluated',
      stateLabel: 'No completed exam score recorded.',
    };
  }
  const formatted = `${applicant.exam_percentage.toFixed(1)}%`;
  const status = (applicant.exam_status ?? '').trim().toLowerCase();
  if (status === 'pass') {
    return {
      valueText: formatted,
      stateLabel: `Passed exam threshold (${passThreshold}%)`,
    };
  }
  if (status === 'fail') {
    return {
      valueText: formatted,
      stateLabel: `Did not meet exam threshold (${passThreshold}%)`,
    };
  }
  return {
    valueText: formatted,
    stateLabel: status ? `Exam status: ${status}` : 'Exam threshold status unavailable',
  };
}

export interface CodingSubmissionEvidenceDisplay {
  hasEvidence: boolean;
  scoreText: string;
  testsText: string;
  statusText: string;
  submissionsNote: string;
}

export function formatCodingEvidence(
  applicant: Pick<
    RecruiterApplicantRecord,
    'test_case_score' | 'coding_passed_tests' | 'coding_total_tests' | 'coding_status' | 'coding_submissions_count'
  >
): CodingSubmissionEvidenceDisplay {
  const hasAny =
    applicant.coding_submissions_count > 0 ||
    applicant.test_case_score !== null ||
    applicant.coding_passed_tests !== null ||
    applicant.coding_total_tests !== null ||
    applicant.coding_status !== null;

  if (!hasAny) {
    return {
      hasEvidence: false,
      scoreText: 'Not yet evaluated',
      testsText: 'Unavailable',
      statusText: 'No coding submission recorded',
      submissionsNote: 'No coding submissions are recorded for the latest exam session.',
    };
  }

  const scoreText =
    applicant.test_case_score !== null
      ? `${applicant.test_case_score.toFixed(1)}%`
      : 'Evaluation unavailable';

  const testsText =
    applicant.coding_passed_tests !== null && applicant.coding_total_tests !== null
      ? `${applicant.coding_passed_tests} / ${applicant.coding_total_tests} tests passed`
      : 'Test count unavailable';

  const rawStatus = (applicant.coding_status ?? '').trim().toLowerCase();
  const statusText =
    rawStatus === 'passed'
      ? 'Passed'
      : rawStatus === 'failed'
      ? 'Failed'
      : rawStatus === 'error'
      ? 'Execution error'
      : rawStatus === 'evaluating'
      ? 'Evaluating'
      : 'Unavailable';

  const count = applicant.coding_submissions_count;
  const submissionsNote =
    count > 1
      ? `Showing 1 deterministically selected submission out of ${count} recorded in the latest exam session. This does not represent an overall coding assessment score.`
      : 'Showing 1 recorded submission from the latest exam session. This does not represent an overall coding assessment score.';

  return {
    hasEvidence: true,
    scoreText,
    testsText,
    statusText,
    submissionsNote,
  };
}

export function filterRecruiterApplicants(
  applicants: readonly RecruiterApplicantRecord[],
  search: string
): RecruiterApplicantRecord[] {
  const q = search.trim().toLowerCase();
  if (!q) return [...applicants];
  return applicants.filter((app) => {
    const statusLabel = getApplicantStatusDisplay(app).label.toLowerCase();
    return (
      app.applicant_name.toLowerCase().includes(q) ||
      (app.email ?? '').toLowerCase().includes(q) ||
      String(app.application_id).includes(q) ||
      statusLabel.includes(q)
    );
  });
}

export function buildCandidateReviewPath(
  jobId: number,
  applicationId: number,
  filter?: RecruiterApplicantFilter
): string {
  const params = new URLSearchParams();
  params.set('job_id', String(jobId));
  params.set('application_id', String(applicationId));
  if (filter && filter !== 'all') {
    params.set('filter', filter);
  }
  return `/recruiter/candidate-performance?${params.toString()}`;
}

export function buildApplicantsReturnPath(
  jobId?: number | null,
  filter?: RecruiterApplicantFilter
): string {
  const params = new URLSearchParams();
  if (jobId && Number.isInteger(jobId) && jobId > 0) {
    params.set('job_id', String(jobId));
  }
  if (filter && filter !== 'all') {
    params.set('filter', filter);
  }
  const qs = params.toString();
  return qs ? `/recruiter/applicants?${qs}` : '/recruiter/applicants';
}

// ── Interviews & Human Decisions (Step 7B-5) ────────────────────────────────

export type RecruiterPreInterviewDecision = 'interview' | 'reject';
export type RecruiterPostInterviewDecision = 'selected' | 'rejected';

export interface RecruiterInterviewRecord {
  interview_id: number;
  application_id: number;
  applicant_name: string;
  job_title: string;
  time: string;
  meeting_link: string;
  status: string;
  decision: string | null;
}

export interface RecruiterDecisionResult {
  application_id: number;
  decision: RecruiterPreInterviewDecision;
  message: string;
}

export interface RecruiterInterviewSchedulePayload {
  scheduled_time: string;
  notes?: string | null;
}

export interface RecruiterInterviewScheduleResult {
  interview_id: number;
  meeting_link: string;
  scheduled_time: string;
  questions_generated: number;
}

export interface RecruiterInterviewReschedulePayload {
  application_id: number;
  expected_interview_id: number;
  expected_scheduled_time: string;
  scheduled_time: string;
}

export interface RecruiterInterviewRescheduleResult {
  application_id: number;
  interview_id?: number;
  scheduled_time: string;
  message: string;
}

export interface RecruiterInterviewResultPayload {
  decision: RecruiterPostInterviewDecision;
}

export interface RecruiterInterviewResultResponse {
  application_id: number;
  decision: RecruiterPostInterviewDecision;
  message: string;
}

const KNOWN_PIPELINE_STAGES = new Set<string>([
  'selected',
  'interview_rejected',
  'interview_scheduled',
  'shortlisted',
  'exam_passed',
  'ats_passed',
  'ats_pending',
  'ats_failed',
]);

const KNOWN_INTERVIEW_STATUSES = new Set<string>([
  'scheduled',
  'completed',
  'cancelled',
]);

const TERMINAL_DECISION_TOKENS = new Set<string>(['selected', 'rejected', 'reject']);
const TIME_24H_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const NAIVE_DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/;
export const MAX_SCHEDULE_NOTES_LENGTH = 2000;

/**
 * Validates that a meeting URL uses http: or https: and contains no control characters.
 * Rejects javascript:, data:, vbscript:, file:, relative URLs, and malformed strings.
 */
export function isSafeMeetingUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Formats naive backend timestamp strings verbatim as YYYY-MM-DD HH:MM without
 * appending Z or applying UTC conversion.
 */
export function formatNaiveInterviewDateTime(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return 'Date unavailable';
  const trimmed = raw.trim();
  if (!trimmed) return 'Date unavailable';
  const match = NAIVE_DATETIME_PATTERN.exec(trimmed);
  if (!match) return trimmed;
  const [, yyyy, mm, dd, hh, min] = match;
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

/**
 * Returns YYYY-MM-DD HH:MM when both date and 24-hour time inputs are valid;
 * otherwise returns null. Never appends Z or converts timezones.
 */
export function serializeScheduledDateTime(
  dateValue: string,
  timeValue: string
): string | null {
  const d = dateValue.trim();
  const t = timeValue.trim();
  if (!isValidDateOnly(d) || !TIME_24H_PATTERN.test(t)) return null;
  return `${d} ${t}`;
}

const UTC_OFFSET_PATTERN = /UTC([+-])(\d{2}):(\d{2})/;

/**
 * Extracts a signed offset in minutes from a backend timezone label such as
 * 'UTC+05:30' or 'Asia/Kolkata (UTC+05:30)'. Returns null if unavailable.
 */
export function parseUtcOffsetMinutes(tzLabel: string | null | undefined): number | null {
  if (typeof tzLabel !== 'string') return null;
  const match = UTC_OFFSET_PATTERN.exec(tzLabel);
  if (!match) return null;
  const sign = match[1] === '-' ? -1 : 1;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || minutes > 59) return null;
  return sign * (hours * 60 + minutes);
}

/**
 * Returns a Date whose local getters (year/month/date/hours/minutes) reflect
 * the current wall-clock time in the authoritative backend timezone offset.
 * Falls back to `referenceNow` if no valid offset is available.
 */
export function getNowInOffsetWallClock(
  offsetMinutes: number | null,
  referenceNow: Date = new Date()
): Date {
  if (offsetMinutes === null) return referenceNow;
  const shiftedMs = referenceNow.getTime() + offsetMinutes * 60_000;
  const shifted = new Date(shiftedMs);
  return new Date(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    shifted.getUTCHours(),
    shifted.getUTCMinutes(),
    shifted.getUTCSeconds(),
    0
  );
}

/**
 * Checks whether a naive YYYY-MM-DD HH:MM timestamp is earlier than `now`
 * interpreted in local wall-clock time (no implicit UTC shift).
 */
export function isScheduledDateTimeInPast(
  scheduledTime: string | null | undefined,
  now: Date = new Date()
): boolean {
  if (typeof scheduledTime !== 'string') return false;
  const match = NAIVE_DATETIME_PATTERN.exec(scheduledTime.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? '0');
  const datePart = `${match[1]}-${match[2]}-${match[3]}`;
  if (!isValidDateOnly(datePart)) return false;
  const local = new Date(year, month - 1, day, hour, minute, second, 0);
  return !Number.isNaN(local.getTime()) && local.getTime() < now.getTime();
}

export interface InterviewScheduleFormInput {
  date: string;
  time: string;
  notes?: string;
}

export interface InterviewScheduleValidationResult {
  errors: { date?: string; time?: string; notes?: string };
  scheduledTime: string | null;
  normalizedNotes: string | null;
}

export function validateInterviewScheduleInput(
  input: InterviewScheduleFormInput,
  now: Date = new Date()
): InterviewScheduleValidationResult {
  const errors: { date?: string; time?: string; notes?: string } = {};
  const d = input.date.trim();
  const t = input.time.trim();

  if (!d) {
    errors.date = 'Choose an interview date.';
  } else if (!isValidDateOnly(d)) {
    errors.date = 'Enter a valid date in YYYY-MM-DD format.';
  }

  if (!t) {
    errors.time = 'Choose an interview time.';
  } else if (!TIME_24H_PATTERN.test(t)) {
    errors.time = 'Enter a valid 24-hour time (HH:MM).';
  }

  let scheduledTime: string | null = null;
  if (!errors.date && !errors.time) {
    scheduledTime = serializeScheduledDateTime(d, t);
    if (!scheduledTime) {
      errors.date = 'Enter a valid date and time.';
    } else if (isScheduledDateTimeInPast(scheduledTime, now)) {
      errors.time = 'Choose a future date and time in your local timezone.';
      scheduledTime = null;
    }
  }

  const rawNotes = (input.notes ?? '').trim();
  if (rawNotes.length > MAX_SCHEDULE_NOTES_LENGTH) {
    errors.notes = `Notes must be ${MAX_SCHEDULE_NOTES_LENGTH} characters or fewer.`;
  }

  return {
    errors,
    scheduledTime,
    normalizedNotes: rawNotes.length > 0 ? rawNotes : null,
  };
}

export function validateInterviewRescheduleInput(
  input: { date: string; time: string },
  currentScheduledTime?: string | null,
  now: Date = new Date()
): { errors: { date?: string; time?: string }; scheduledTime: string | null } {
  const base = validateInterviewScheduleInput({ date: input.date, time: input.time }, now);
  const errors: { date?: string; time?: string } = {};
  if (base.errors.date) errors.date = base.errors.date;
  if (base.errors.time) errors.time = base.errors.time;

  let scheduledTime = base.scheduledTime;
  if (scheduledTime && currentScheduledTime) {
    const normalizedCurrent = formatNaiveInterviewDateTime(currentScheduledTime);
    if (scheduledTime === normalizedCurrent) {
      errors.time = 'Choose a different date or time from the current schedule.';
      scheduledTime = null;
    }
  }

  return { errors, scheduledTime };
}

export function validateRecruiterDecisionInput(
  applicationId: number,
  decision: string
): RecruiterPreInterviewDecision | null {
  if (!isPositiveInt(applicationId)) return null;
  if (decision === 'interview' || decision === 'reject') return decision;
  return null;
}

export function validateInterviewResultInput(
  applicationId: number,
  decision: string
): RecruiterPostInterviewDecision | null {
  if (!isPositiveInt(applicationId)) return null;
  if (decision === 'selected' || decision === 'rejected') return decision;
  return null;
}

export function parseRecruiterInterviewsResponse(
  raw: unknown
): RecruiterInterviewRecord[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) return null;
  const rows: RecruiterInterviewRecord[] = [];
  for (const item of raw.data) {
    if (!isRecord(item)) return null;
    const decision = item.decision ?? null;
    if (
      !isPositiveInt(item.interview_id) ||
      !isPositiveInt(item.application_id) ||
      typeof item.applicant_name !== 'string' ||
      typeof item.job_title !== 'string' ||
      typeof item.time !== 'string' ||
      typeof item.meeting_link !== 'string' ||
      typeof item.status !== 'string' ||
      !isNullableString(decision)
    ) {
      return null;
    }
    rows.push({
      interview_id: item.interview_id,
      application_id: item.application_id,
      applicant_name: item.applicant_name,
      job_title: item.job_title,
      time: item.time,
      meeting_link: item.meeting_link,
      status: item.status,
      decision,
    });
  }
  return rows;
}

export function parseRecruiterDecisionResponse(
  raw: unknown,
  expectedDecision: RecruiterPreInterviewDecision
): RecruiterDecisionResult | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  if (!isPositiveInt(raw.data.application_id)) return null;
  if (raw.data.decision !== expectedDecision) return null;
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : expectedDecision === 'interview'
      ? 'Interview invitation recorded.'
      : 'Rejection decision recorded.';
  return {
    application_id: raw.data.application_id,
    decision: expectedDecision,
    message,
  };
}

export function parseInterviewScheduleResponse(
  raw: unknown
): RecruiterInterviewScheduleResult | null {
  if (!isRecord(raw)) return null;
  if (
    !isPositiveInt(raw.interview_id) ||
    typeof raw.meeting_link !== 'string' ||
    !raw.meeting_link.trim() ||
    typeof raw.scheduled_time !== 'string' ||
    !raw.scheduled_time.trim() ||
    !isNonNegativeInt(raw.questions_generated)
  ) {
    return null;
  }
  return {
    interview_id: raw.interview_id,
    meeting_link: raw.meeting_link.trim(),
    scheduled_time: raw.scheduled_time.trim(),
    questions_generated: raw.questions_generated,
  };
}

export function parseInterviewRescheduleResponse(
  raw: unknown
): RecruiterInterviewRescheduleResult | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  if (
    !isPositiveInt(raw.data.application_id) ||
    typeof raw.data.scheduled_time !== 'string' ||
    !raw.data.scheduled_time.trim()
  ) {
    return null;
  }
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : 'Interview rescheduled.';
  const interviewId = raw.data.interview_id;
  if (interviewId !== undefined && !isPositiveInt(interviewId)) {
    return null;
  }
  return {
    application_id: raw.data.application_id,
    ...(typeof interviewId === 'number' ? { interview_id: interviewId } : {}),
    scheduled_time: raw.data.scheduled_time.trim(),
    message,
  };
}

export function parseInterviewResultResponse(
  raw: unknown,
  expectedDecision: RecruiterPostInterviewDecision
): RecruiterInterviewResultResponse | null {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) return null;
  if (!isPositiveInt(raw.data.application_id)) return null;
  if (raw.data.decision !== expectedDecision) return null;
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : expectedDecision === 'selected'
      ? 'Selection decision recorded.'
      : 'Rejection decision recorded.';
  return {
    application_id: raw.data.application_id,
    decision: expectedDecision,
    message,
  };
}

function normalizeDecisionToken(raw: string | null | undefined): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export interface PartitionedCandidateInterviews {
  latestInterview: RecruiterInterviewRecord | null;
  activeInterview: RecruiterInterviewRecord | null;
  historicalInterviews: RecruiterInterviewRecord[];
  needsRefresh: boolean;
}

/**
 * Selects the latest interview record deterministically using the authoritative
 * `candidate.latest_interview_id` returned by GET /recruiter/applicants/{job_id}.
 *
 * Never guesses the active interview from scheduled_time or highest ID alone.
 * If `latest_interview_id` is non-null and missing from `allInterviews`, marks
 * `needsRefresh: true` so interview mutations remain disabled until refreshed.
 */
export function partitionCandidateInterviews(
  allInterviews: readonly RecruiterInterviewRecord[],
  applicationId: number,
  candidate?: Pick<
    RecruiterApplicantRecord,
    | 'interview_scheduled'
    | 'interview_decision'
    | 'recruiter_decision'
    | 'interview_status'
    | 'interview_time'
    | 'interview_link'
  > & { latest_interview_id?: number | null } | null
): PartitionedCandidateInterviews {
  const matching = allInterviews
    .filter((iv) => iv.application_id === applicationId)
    .sort((a, b) => b.interview_id - a.interview_id);

  const authId = candidate?.latest_interview_id ?? null;

  if (matching.length === 0) {
    return {
      latestInterview: null,
      activeInterview: null,
      historicalInterviews: [],
      needsRefresh: authId !== null,
    };
  }

  let latest: RecruiterInterviewRecord | null = null;
  const needsRefresh = false;

  if (authId !== null) {
    latest = matching.find((iv) => iv.interview_id === authId) ?? null;
    if (!latest) {
      return {
        latestInterview: null,
        activeInterview: null,
        historicalInterviews: matching,
        needsRefresh: true,
      };
    }
  } else if (candidate && (candidate.interview_status || candidate.interview_time || candidate.interview_link)) {
    const targetStatus = (candidate.interview_status ?? '').trim().toLowerCase();
    const targetTime = candidate.interview_time
      ? formatNaiveInterviewDateTime(candidate.interview_time)
      : '';
    const targetLink = (candidate.interview_link ?? '').trim();

    latest =
      matching.find((iv) => {
        const statusOk = !targetStatus || iv.status.trim().toLowerCase() === targetStatus;
        const timeOk = !targetTime || formatNaiveInterviewDateTime(iv.time) === targetTime;
        const linkOk = !targetLink || iv.meeting_link.trim() === targetLink;
        return statusOk && timeOk && linkOk;
      }) ?? null;

    if (!latest && targetStatus && targetTime) {
      latest =
        matching.find(
          (iv) =>
            iv.status.trim().toLowerCase() === targetStatus &&
            formatNaiveInterviewDateTime(iv.time) === targetTime
        ) ?? null;
    }

    if (!latest) {
      return {
        latestInterview: null,
        activeInterview: null,
        historicalInterviews: matching,
        needsRefresh: true,
      };
    }
  } else {
    latest = matching[0];
  }

  const others = matching.filter((iv) => iv.interview_id !== latest.interview_id);
  const candidateFinal = candidate
    ? normalizeDecisionToken(candidate.interview_decision)
    : '';
  const candidateRec = candidate
    ? normalizeDecisionToken(candidate.recruiter_decision)
    : '';
  const hasCandidateTerminal =
    TERMINAL_DECISION_TOKENS.has(candidateFinal) ||
    TERMINAL_DECISION_TOKENS.has(candidateRec);
  const latestDecision = normalizeDecisionToken(latest.decision);
  const isLatestActive =
    latest.status.trim().toLowerCase() === 'scheduled' &&
    !TERMINAL_DECISION_TOKENS.has(latestDecision) &&
    !hasCandidateTerminal &&
    (candidate ? candidate.interview_scheduled : true);

  return {
    latestInterview: latest,
    activeInterview: isLatestActive ? latest : null,
    historicalInterviews: isLatestActive ? others : [latest, ...others],
    needsRefresh,
  };
}

export type CandidateWorkflowState =
  | 'selected'
  | 'rejected'
  | 'ats_failed'
  | 'interview_completed_pending'
  | 'interview_scheduled'
  | 'interview_invited'
  | 'interview_cancelled'
  | 'ats_evaluated'
  | 'ats_pending'
  | 'unknown';

export interface CandidateActionPermissions {
  workflowState: CandidateWorkflowState;
  stateLabel: string;
  explanation: string;
  canInvite: boolean;
  canSchedule: boolean;
  canReschedule: boolean;
  canPreInterviewReject: boolean;
  canRecordSelection: boolean;
  canRecordPostInterviewRejection: boolean;
  isTerminal: boolean;
  hasPendingAtsNotice: boolean;
}

const NONE_ACTIONS = {
  canInvite: false,
  canSchedule: false,
  canReschedule: false,
  canPreInterviewReject: false,
  canRecordSelection: false,
  canRecordPostInterviewRejection: false,
};

/**
 * Authoritative frontend transition matrix mirroring Step 7B-1 backend rules
 * with strict first-writer-wins and fail-closed unknown-state handling.
 * Backend transaction guards remain authoritative.
 */
export function getCandidateActionPermissions(
  applicant: Pick<
    RecruiterApplicantRecord,
    | 'pipeline_stage'
    | 'eligibility_status'
    | 'interview_scheduled'
    | 'interview_status'
    | 'interview_decision'
    | 'recruiter_decision'
  >
): CandidateActionPermissions {
  const stage = applicant.pipeline_stage.trim().toLowerCase();
  const finalDecision = normalizeDecisionToken(applicant.interview_decision);
  const recDecision = normalizeDecisionToken(applicant.recruiter_decision);
  const ivStatus = normalizeDecisionToken(applicant.interview_status);

  if (!KNOWN_PIPELINE_STAGES.has(stage)) {
    return {
      workflowState: 'unknown',
      stateLabel: 'Status unavailable',
      explanation:
        'Actions are disabled because the application status could not be recognized safely.',
      ...NONE_ACTIONS,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  if (ivStatus !== '' && !KNOWN_INTERVIEW_STATUSES.has(ivStatus)) {
    return {
      workflowState: 'unknown',
      stateLabel: 'Status unavailable',
      explanation:
        'Actions are disabled because the latest interview status could not be recognized safely.',
      ...NONE_ACTIONS,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  // Terminal decisions (strict first-writer-wins; no reversal supported in backend).
  if (
    stage === 'selected' ||
    finalDecision === 'selected' ||
    recDecision === 'selected'
  ) {
    return {
      workflowState: 'selected',
      stateLabel: 'Selected (terminal)',
      explanation:
        'A selection decision has already been recorded. Selection does not confirm an employment contract or completed hire, and cannot be reversed here.',
      ...NONE_ACTIONS,
      isTerminal: true,
      hasPendingAtsNotice: false,
    };
  }

  if (
    stage === 'interview_rejected' ||
    finalDecision === 'rejected' ||
    finalDecision === 'reject' ||
    recDecision === 'rejected' ||
    recDecision === 'reject'
  ) {
    return {
      workflowState: 'rejected',
      stateLabel: 'Rejected (terminal)',
      explanation:
        'A rejection decision has already been recorded and cannot be changed or reversed here.',
      ...NONE_ACTIONS,
      isTerminal: true,
      hasPendingAtsNotice: false,
    };
  }

  // ATS screening rejection (conservatively disabled to prevent contradictory state).
  if (stage === 'ats_failed' || applicant.eligibility_status === 2) {
    return {
      workflowState: 'ats_failed',
      stateLabel: 'Rejected (ATS)',
      explanation:
        'This application did not meet ATS screening eligibility. Actions are disabled here because no explicit ATS-override workflow is currently defined.',
      ...NONE_ACTIONS,
      isTerminal: true,
      hasPendingAtsNotice: false,
    };
  }

  // Completed interview without a terminal decision: backend currently rejects
  // POST /interview/result and /recruiter/interview/result with HTTP 409 when
  // interview.status === 'completed' (verified in Step 7C-1 live MySQL test 11A).
  if (ivStatus === 'completed') {
    return {
      workflowState: 'interview_completed_pending',
      stateLabel: 'Interview completed — decision pending',
      explanation:
        'This interview is marked completed without a final decision. Actions are disabled here because the current backend rejects decision updates on completed interviews (HTTP 409).',
      ...NONE_ACTIONS,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  // Active scheduled interview (reschedule or record final decision; no cancel endpoint exists).
  if (applicant.interview_scheduled || ivStatus === 'scheduled') {
    return {
      workflowState: 'interview_scheduled',
      stateLabel: 'Interview scheduled',
      explanation:
        'You can reschedule this interview or record a final selection or rejection decision. Interview cancellation is not supported in the current backend.',
      ...NONE_ACTIONS,
      canReschedule: true,
      canRecordSelection: true,
      canRecordPostInterviewRejection: true,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  // Existing interview invitation (strict first-writer-wins: blocks repeat invite & pre-interview reject).
  if (recDecision === 'interview') {
    return {
      workflowState: 'interview_invited',
      stateLabel:
        ivStatus === 'cancelled'
          ? 'Interview invited (previous interview cancelled)'
          : 'Interview invited',
      explanation:
        'An interview invitation is recorded with no active scheduled time. Under strict first-writer-wins rules, you can schedule an interview now; repeating the invitation or overwriting it with a rejection is blocked.',
      ...NONE_ACTIONS,
      canSchedule: true,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  // Guard against unrecognized recruiter_decision strings (fail closed).
  if (recDecision !== '') {
    return {
      workflowState: 'unknown',
      stateLabel: 'Status unavailable',
      explanation:
        'Actions are disabled because the existing recruiter decision value could not be recognized safely.',
      ...NONE_ACTIONS,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  // Historical cancelled interview with no active invitation or terminal decision.
  if (ivStatus === 'cancelled') {
    return {
      workflowState: 'interview_cancelled',
      stateLabel: 'Previous interview cancelled',
      explanation:
        'A previous interview was cancelled with no final decision recorded. You may record a new invitation, schedule a new interview, or record a terminal rejection.',
      canInvite: true,
      canSchedule: true,
      canReschedule: false,
      canPreInterviewReject: true,
      canRecordSelection: false,
      canRecordPostInterviewRejection: false,
      isTerminal: false,
      hasPendingAtsNotice: applicant.eligibility_status === 0,
    };
  }

  // ATS evaluated (passed / exam passed / shortlisted).
  if (applicant.eligibility_status === 1) {
    return {
      workflowState: 'ats_evaluated',
      stateLabel: 'Eligible for recruiter action',
      explanation:
        'Record an explicit interview invitation, schedule an interview with a meeting link, or record a terminal rejection based on your human review.',
      canInvite: true,
      canSchedule: true,
      canReschedule: false,
      canPreInterviewReject: true,
      canRecordSelection: false,
      canRecordPostInterviewRejection: false,
      isTerminal: false,
      hasPendingAtsNotice: false,
    };
  }

  // Pending ATS screening (eligibility_status === 0): conservative human actions with explicit notice.
  if (applicant.eligibility_status === 0) {
    return {
      workflowState: 'ats_pending',
      stateLabel: 'Pending assessment',
      explanation:
        'ATS screening has not completed yet. You may record an explicit invitation or terminal rejection after human review; direct scheduling is withheld until an invitation is recorded or ATS screening completes.',
      canInvite: true,
      canSchedule: false,
      canReschedule: false,
      canPreInterviewReject: true,
      canRecordSelection: false,
      canRecordPostInterviewRejection: false,
      isTerminal: false,
      hasPendingAtsNotice: true,
    };
  }

  return {
    workflowState: 'unknown',
    stateLabel: 'Status unavailable',
    explanation:
      'Actions are disabled because the application eligibility status could not be recognized safely.',
    ...NONE_ACTIONS,
    isTerminal: false,
    hasPendingAtsNotice: false,
  };
}

// ─── Session-Scoped Post Job Uncertain-Outcome Guard ─────────────────────────
// Stores ONLY non-sensitive metadata keyed by authenticated user_id.
// Never stores job title, description, salary, location, or any form contents.
// Note: This is a tab-scoped UX safeguard and does not replace server-side
// idempotency or persist across separate browsers/devices.

export interface UncertainJobSubmitState {
  recordedAt: string;
  jobsListReviewedAt: string | null;
}

export interface KeyValueStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const UNCERTAIN_JOB_KEY_PREFIX = 'nextgen.recruiter.job_submit_uncertain.v1:';

function resolveSessionStorage(storage?: KeyValueStorageLike | null): KeyValueStorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getUncertainJobSubmitKey(userId: number): string {
  return `${UNCERTAIN_JOB_KEY_PREFIX}${userId}`;
}

export function readUncertainJobSubmitState(
  userId: number | null | undefined,
  storage?: KeyValueStorageLike | null
): UncertainJobSubmitState | null {
  if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0) {
    return null;
  }
  const store = resolveSessionStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(getUncertainJobSubmitKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const recordedAt = typeof parsed.recordedAt === 'string' ? parsed.recordedAt.trim() : '';
    if (!recordedAt) {
      return null;
    }
    const reviewed: string | null =
      typeof parsed.jobsListReviewedAt === 'string' ? parsed.jobsListReviewedAt : null;
    return {
      recordedAt,
      jobsListReviewedAt: reviewed,
    };
  } catch {
    return null;
  }
}

export function recordUncertainJobSubmit(
  userId: number | null | undefined,
  storage?: KeyValueStorageLike | null,
  nowIso: string = new Date().toISOString()
): UncertainJobSubmitState | null {
  if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0) {
    return null;
  }
  const state: UncertainJobSubmitState = {
    recordedAt: nowIso,
    jobsListReviewedAt: null,
  };
  const store = resolveSessionStorage(storage);
  if (store) {
    try {
      store.setItem(getUncertainJobSubmitKey(userId), JSON.stringify(state));
    } catch {
      // Ignore storage quota/privacy mode failures; in-memory lock still applies.
    }
  }
  return state;
}

export function markUncertainJobListReviewed(
  userId: number | null | undefined,
  storage?: KeyValueStorageLike | null,
  nowIso: string = new Date().toISOString()
): UncertainJobSubmitState | null {
  const existing = readUncertainJobSubmitState(userId, storage);
  if (!existing || typeof userId !== 'number') return null;
  const updated: UncertainJobSubmitState = {
    recordedAt: existing.recordedAt,
    jobsListReviewedAt: nowIso,
  };
  const store = resolveSessionStorage(storage);
  if (store) {
    try {
      store.setItem(getUncertainJobSubmitKey(userId), JSON.stringify(updated));
    } catch {
      // Ignore storage write errors.
    }
  }
  return updated;
}

export function clearUncertainJobSubmitState(
  userId: number | null | undefined,
  storage?: KeyValueStorageLike | null
): void {
  if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0) {
    return;
  }
  const store = resolveSessionStorage(storage);
  if (!store) return;
  try {
    store.removeItem(getUncertainJobSubmitKey(userId));
  } catch {
    // Ignore storage removal errors.
  }
}

// ── Recruiter Text AI Interview Review (surveillance & auto-hiring excluded) ─

export type RecruiterAiEvaluationCoverage = 'complete' | 'partial' | 'unavailable';

export interface RecruiterAiInterviewSessionItem {
  session_id: number;
  application_id: number;
  job_id: number | null;
  status: string;
  total_questions: number;
  max_questions: number;
  recruiter_decision: string | null;
  created_at: string;
}

export interface RecruiterAiInterviewAnswerItem {
  question_number: number;
  question: string;
  question_type: string | null;
  transcript: string;
  evaluation_available: boolean;
}

export interface RecruiterAiInterviewDetail {
  session_id: number;
  status: string;
  total_answers: number;
  evaluated_answers: number;
  evaluation_coverage: RecruiterAiEvaluationCoverage;
  recruiter_decision: string | null;
  answers: RecruiterAiInterviewAnswerItem[];
}

export interface RecruiterAiDecisionResult {
  session_id: number;
  decision: 'selected' | 'rejected';
  message: string;
}

export function parseRecruiterAiSessionsResponse(
  raw: unknown
): RecruiterAiInterviewSessionItem[] | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.sessions)) {
    return null;
  }
  const sessions: RecruiterAiInterviewSessionItem[] = [];
  for (const item of raw.sessions) {
    if (!isRecord(item)) return null;
    if (
      !isPositiveInt(item.session_id) ||
      !isPositiveInt(item.application_id) ||
      typeof item.status !== 'string' ||
      !isNonNegativeInt(item.total_questions) ||
      !isNonNegativeInt(item.max_questions)
    ) {
      return null;
    }
    sessions.push({
      session_id: item.session_id,
      application_id: item.application_id,
      job_id: isPositiveInt(item.job_id) ? item.job_id : null,
      status: item.status,
      total_questions: item.total_questions,
      max_questions: item.max_questions,
      recruiter_decision:
        typeof item.recruiter_decision === 'string' && item.recruiter_decision.trim()
          ? item.recruiter_decision.trim()
          : null,
      created_at: typeof item.created_at === 'string' ? item.created_at : '',
    });
  }
  return sessions;
}

export function parseRecruiterAiDetailResponse(
  raw: unknown
): RecruiterAiInterviewDetail | null {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.answers)) {
    return null;
  }
  if (!isPositiveInt(raw.session_id) || typeof raw.status !== 'string') {
    return null;
  }
  const answers: RecruiterAiInterviewAnswerItem[] = [];
  for (const item of raw.answers) {
    if (!isRecord(item)) return null;
    if (!isPositiveInt(item.question_number)) return null;
    answers.push({
      question_number: item.question_number,
      question: typeof item.question === 'string' ? item.question : '',
      question_type: typeof item.question_type === 'string' ? item.question_type : null,
      transcript: typeof item.transcript === 'string' ? item.transcript : '',
      evaluation_available: item.evaluation_available === true,
    });
  }
  const totalAnswers = isNonNegativeInt(raw.total_answers) ? raw.total_answers : answers.length;
  const evaluatedAnswers = isNonNegativeInt(raw.evaluated_answers)
    ? raw.evaluated_answers
    : answers.filter((a) => a.evaluation_available).length;
  const covRaw = raw.evaluation_coverage;
  const evaluation_coverage: RecruiterAiEvaluationCoverage =
    covRaw === 'complete' || covRaw === 'partial' || covRaw === 'unavailable'
      ? covRaw
      : totalAnswers === 0 || evaluatedAnswers === 0
      ? 'unavailable'
      : evaluatedAnswers < totalAnswers
      ? 'partial'
      : 'complete';

  return {
    session_id: raw.session_id,
    status: raw.status,
    total_answers: totalAnswers,
    evaluated_answers: evaluatedAnswers,
    evaluation_coverage,
    recruiter_decision:
      typeof raw.recruiter_decision === 'string' && raw.recruiter_decision.trim()
        ? raw.recruiter_decision.trim()
        : null,
    answers,
  };
}

export function parseRecruiterAiDecisionResponse(
  raw: unknown,
  expectedDecision: 'selected' | 'rejected'
): RecruiterAiDecisionResult | null {
  if (!isRecord(raw) || raw.success !== true || !isPositiveInt(raw.session_id)) {
    return null;
  }
  if (raw.decision !== expectedDecision) return null;
  return {
    session_id: raw.session_id,
    decision: expectedDecision,
    message:
      typeof raw.message === 'string' && raw.message.trim()
        ? raw.message
        : `Candidate marked as '${expectedDecision}' successfully.`,
  };
}

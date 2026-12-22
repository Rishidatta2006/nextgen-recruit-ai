// Strict runtime-validated types and pure helpers for the live Admin Portal
// (Step 8B-2: Dashboard and Analytics only).
// Matches backend/app/routes/admin.py GET /admin/analytics exactly.

export const ADMIN_JOB_STATUS_ORDER = [
  'Pending Approval',
  'Approved',
  'Rejected',
  'Closed',
] as const;

export const ADMIN_APP_STAGE_ORDER = [
  'Pending',
  'ATS Passed',
  'Shortlisted',
  'Selected',
  'Rejected',
] as const;

export interface AdminCountEntry {
  key: string;
  label: string;
  count: number;
  isUnknown?: boolean;
  toneClass?: string;
}

export interface AdminAnalyticsData {
  total_users: number;
  total_applicants: number;
  total_recruiters: number;
  total_superadmins: number;
  other_users: number;
  pending_recruiters: number;
  pending_jobs: number;
  total_jobs: number;
  job_status_counts: Record<string, number>;
  total_applications: number;
  application_stage_counts: Record<string, number>;
  total_interviews: number;
  active_scheduled_interviews: number;
  total_hires: number;
  selected_applications: number;
}

export type AdminAnalyticsParseResult =
  | { status: 'ok'; data: AdminAnalyticsData }
  | { status: 'invalid'; reason: string }
  | { status: 'inconsistent'; reason: string; issues: string[] };

export interface AdminRouteSpec {
  path: string;
  label: string;
  stageLabel: string;
  description: string;
}

export const ADMIN_PENDING_ROUTES: readonly AdminRouteSpec[] = [] as const;

export const ADMIN_ANALYTICS_METRIC_NOTES = {
  totalUsers: 'Total user accounts across all roles (includes superadmin accounts).',
  totalApplicants: 'User accounts with the applicant role (not applicant profiles).',
  totalRecruiters: 'User accounts with the recruiter role (not verified recruiter profiles).',
  totalJobs: 'All stored job records across pending, approved, rejected, and closed states.',
  totalApplications: 'Application records submitted (not unique people).',
  totalInterviews:
    'All historical interview records, including completed, cancelled, and rescheduled entries.',
  activeScheduledInterviews:
    'Applications whose latest interview record is scheduled without a final decision. Includes rows whose scheduled time has passed if still marked scheduled; does not confirm an interview occurred.',
  selectedApplications:
    'Selected application records (matches legacy total_hires alias). Does not confirm employment contracts, completed hires, or unique individuals.',
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function parseDistributionObject(
  raw: unknown,
  requiredKeys: readonly string[],
  fieldName: string
): { ok: true; value: Record<string, number> } | { ok: false; reason: string } {
  if (!isRecord(raw)) {
    return { ok: false, reason: `Malformed ${fieldName} distribution in analytics response.` };
  }
  const result: Record<string, number> = {};
  for (const key of requiredKeys) {
    if (!(key in raw)) {
      return { ok: false, reason: `Missing required ${fieldName} category "${key}".` };
    }
    const v = raw[key];
    if (!isNonNegativeSafeInt(v)) {
      return { ok: false, reason: `Invalid count for ${fieldName} category "${key}".` };
    }
    result[key] = v;
  }
  // Preserve any additional backend-reported categories (e.g. "Unknown") honestly.
  for (const [key, v] of Object.entries(raw)) {
    if (key in result) continue;
    if (!isNonNegativeSafeInt(v)) {
      return { ok: false, reason: `Invalid count for ${fieldName} category "${key}".` };
    }
    result[key] = v;
  }
  return { ok: true, value: result };
}

function sumValues(counts: Record<string, number>): number {
  let total = 0;
  for (const v of Object.values(counts)) {
    total += v;
  }
  return total;
}

export function parseAdminAnalyticsResponse(raw: unknown): AdminAnalyticsParseResult {
  if (!isRecord(raw) || raw.success !== true || !isRecord(raw.data)) {
    return { status: 'invalid', reason: 'Unexpected analytics response envelope from server.' };
  }
  const d = raw.data;

  const requiredCountFields = [
    'total_users',
    'total_applicants',
    'total_recruiters',
    'total_superadmins',
    'other_users',
    'pending_recruiters',
    'pending_jobs',
    'total_jobs',
    'total_applications',
    'total_interviews',
    'active_scheduled_interviews',
    'total_hires',
    'selected_applications',
  ] as const;

  for (const key of requiredCountFields) {
    if (!(key in d) || !isNonNegativeSafeInt(d[key])) {
      return {
        status: 'invalid',
        reason: `Missing or invalid numeric count for "${key}".`,
      };
    }
  }

  const jobDist = parseDistributionObject(
    d.job_status_counts,
    ADMIN_JOB_STATUS_ORDER,
    'job_status_counts'
  );
  if (!jobDist.ok) {
    return { status: 'invalid', reason: (jobDist as { ok: false; reason: string }).reason };
  }

  const appDist = parseDistributionObject(
    d.application_stage_counts,
    ADMIN_APP_STAGE_ORDER,
    'application_stage_counts'
  );
  if (!appDist.ok) {
    return { status: 'invalid', reason: (appDist as { ok: false; reason: string }).reason };
  }

  const data: AdminAnalyticsData = {
    total_users: d.total_users as number,
    total_applicants: d.total_applicants as number,
    total_recruiters: d.total_recruiters as number,
    total_superadmins: d.total_superadmins as number,
    other_users: d.other_users as number,
    pending_recruiters: d.pending_recruiters as number,
    pending_jobs: d.pending_jobs as number,
    total_jobs: d.total_jobs as number,
    job_status_counts: jobDist.value,
    total_applications: d.total_applications as number,
    application_stage_counts: appDist.value,
    total_interviews: d.total_interviews as number,
    active_scheduled_interviews: d.active_scheduled_interviews as number,
    total_hires: d.total_hires as number,
    selected_applications: d.selected_applications as number,
  };

  // Explicit reconciliation checks — never silently fabricate counts or draw misleading charts.
  const issues: string[] = [];
  const roleSum =
    data.total_applicants + data.total_recruiters + data.total_superadmins + data.other_users;
  if (roleSum !== data.total_users) {
    issues.push(
      `User role counts (${roleSum}) do not match total_users (${data.total_users}).`
    );
  }

  const jobSum = sumValues(data.job_status_counts);
  if (jobSum !== data.total_jobs) {
    issues.push(
      `Job status counts (${jobSum}) do not match total_jobs (${data.total_jobs}).`
    );
  }

  if (data.pending_jobs !== data.job_status_counts['Pending Approval']) {
    issues.push(
      `pending_jobs (${data.pending_jobs}) does not match Pending Approval status count (${data.job_status_counts['Pending Approval']}).`
    );
  }

  const appSum = sumValues(data.application_stage_counts);
  if (appSum !== data.total_applications) {
    issues.push(
      `Application stage counts (${appSum}) do not match total_applications (${data.total_applications}).`
    );
  }

  if (data.selected_applications !== data.total_hires) {
    issues.push(
      `selected_applications (${data.selected_applications}) does not match legacy total_hires (${data.total_hires}).`
    );
  }

  if (data.application_stage_counts.Selected !== data.selected_applications) {
    issues.push(
      `Selected stage count (${data.application_stage_counts.Selected}) does not match selected_applications (${data.selected_applications}).`
    );
  }

  if (issues.length > 0) {
    return {
      status: 'inconsistent',
      reason: 'The analytics response returned inconsistent totals and cannot be charted safely.',
      issues,
    };
  }

  return { status: 'ok', data };
}

export function isAdminAnalyticsAllZero(data: AdminAnalyticsData): boolean {
  return (
    data.total_users === 0 &&
    data.total_jobs === 0 &&
    data.total_applications === 0 &&
    data.total_interviews === 0 &&
    data.pending_recruiters === 0 &&
    data.pending_jobs === 0
  );
}

export function formatAdminCount(value: number): string {
  return value.toLocaleString('en-US');
}

export function computeBarPercent(count: number, total: number): number {
  if (!Number.isFinite(count) || !Number.isFinite(total) || total <= 0 || count <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((count / total) * 1000) / 10);
}

export function getAdminRoleDistribution(data: AdminAnalyticsData): AdminCountEntry[] {
  const entries: AdminCountEntry[] = [
    { key: 'applicant', label: 'Applicant accounts', count: data.total_applicants, toneClass: 'bg-primary' },
    { key: 'recruiter', label: 'Recruiter accounts', count: data.total_recruiters, toneClass: 'bg-accent' },
    { key: 'superadmin', label: 'Superadmin accounts', count: data.total_superadmins, toneClass: 'bg-text-muted' },
  ];
  if (data.other_users > 0) {
    entries.push({
      key: 'other',
      label: 'Other / legacy roles',
      count: data.other_users,
      isUnknown: true,
      toneClass: 'bg-warning',
    });
  }
  return entries;
}

export function getAdminJobDistribution(data: AdminAnalyticsData): AdminCountEntry[] {
  const toneMap: Record<string, string> = {
    'Pending Approval': 'bg-text-muted',
    Approved: 'bg-success',
    Rejected: 'bg-danger',
    Closed: 'bg-text-muted/60',
  };
  const entries: AdminCountEntry[] = ADMIN_JOB_STATUS_ORDER.map((label) => ({
    key: label,
    label,
    count: data.job_status_counts[label] ?? 0,
    toneClass: toneMap[label] ?? 'bg-primary',
  }));
  for (const [key, count] of Object.entries(data.job_status_counts)) {
    if ((ADMIN_JOB_STATUS_ORDER as readonly string[]).includes(key)) continue;
    entries.push({
      key,
      label: key === 'Unknown' ? 'Unknown / legacy status' : `Unrecognized (${key})`,
      count,
      isUnknown: true,
      toneClass: 'bg-warning',
    });
  }
  return entries;
}

export function getAdminApplicationStageDistribution(data: AdminAnalyticsData): AdminCountEntry[] {
  const toneMap: Record<string, string> = {
    Pending: 'bg-text-muted',
    'ATS Passed': 'bg-primary',
    Shortlisted: 'bg-accent',
    Selected: 'bg-success',
    Rejected: 'bg-danger',
  };
  const entries: AdminCountEntry[] = ADMIN_APP_STAGE_ORDER.map((label) => ({
    key: label,
    label: label === 'Selected' ? 'Selected applications' : label,
    count: data.application_stage_counts[label] ?? 0,
    toneClass: toneMap[label] ?? 'bg-primary',
  }));
  for (const [key, count] of Object.entries(data.application_stage_counts)) {
    if ((ADMIN_APP_STAGE_ORDER as readonly string[]).includes(key)) continue;
    entries.push({
      key,
      label: `Unrecognized (${key})`,
      count,
      isUnknown: true,
      toneClass: 'bg-warning',
    });
  }
  return entries;
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 8B-3: Recruiter Approvals & Current Recruiters contracts
// Matches backend/app/routes/admin.py exactly.
// ─────────────────────────────────────────────────────────────────────────────

export const RECRUITER_REVIEW_REVISION_PREFIX = 'rv1.';
export const RECRUITER_REVIEW_REVISION_MIN_LEN = 16;
export const RECRUITER_REVIEW_REVISION_MAX_LEN = 128;

export type RecruiterVerificationCategory = 'Pending' | 'Verified' | 'Rejected' | 'Unknown';

export interface AdminPendingRecruiter {
  recruiter_id: number;
  name: string | null;
  email: string | null;
  company: string | null;
  company_email: string | null;
  company_size: string | null;
  /** Strictly validated opaque rv1. token, or null if missing/malformed. Never shown in UI. */
  review_revision: string | null;
  /** Scoped strictly to GET /admin/pending-recruiters (verification_status == 0). */
  verification_status: 0;
}

export interface AdminCurrentRecruiter {
  recruiter_id: number;
  name: string | null;
  email: string | null;
  company: string | null;
  company_email: string | null;
  company_size: string | null;
  verification_status: number | null;
  verification_label: RecruiterVerificationCategory;
}

export type AdminListParseResult<T> =
  | { status: 'ok'; data: T[] }
  | { status: 'invalid'; reason: string };

export interface AdminRecruiterMutationResult {
  success: true;
  message: string;
}

export type AdminRecruiterAction = 'approve' | 'reject';

function isPositiveSafeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function normalizeNullableText(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === null || value === undefined) {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false };
  }
  const trimmed = value.trim();
  return { ok: true, value: trimmed.length > 0 ? trimmed : null };
}

// Exact canonical unpadded URL-safe base64 SHA-256 digest (32 bytes -> 43 chars,
// final 43rd char carries 4 data bits + 2 zero padding bits).
const CANONICAL_REVISION_DIGEST_RE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

function isCanonicalRevisionToken(prefix: string, value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (
    value.length < prefix.length + 43 ||
    value.length > prefix.length + 43 ||
    !value.startsWith(prefix)
  ) {
    return null;
  }
  const digest = value.slice(prefix.length);
  if (!CANONICAL_REVISION_DIGEST_RE.test(digest)) return null;
  return value;
}

/**
 * Validate an opaque server-issued recruiter review revision token structurally
 * (exact prefix + 43-char canonical unpadded URL-safe base64 SHA-256 digest).
 * Never computes HMACs, constructs, trims, or modifies the token.
 */
export function normalizeRecruiterReviewRevision(value: unknown): string | null {
  return isCanonicalRevisionToken(RECRUITER_REVIEW_REVISION_PREFIX, value);
}

export function mapRecruiterVerificationStatus(
  raw: unknown
): RecruiterVerificationCategory {
  if (raw === 0) return 'Pending';
  if (raw === 1) return 'Verified';
  if (raw === 2) return 'Rejected';
  return 'Unknown';
}

export function canReviewPendingRecruiter(
  recruiter: Pick<AdminPendingRecruiter, 'verification_status' | 'review_revision'>
): boolean {
  return (
    recruiter.verification_status === 0 &&
    normalizeRecruiterReviewRevision(recruiter.review_revision) !== null
  );
}

/**
 * Strictly parse GET /admin/pending-recruiters.
 * Strips all unexpected/sensitive fields (allow-list copy only).
 * Invalid/missing review_revision is normalized to null so the row can render
 * honestly with review actions disabled rather than crashing or using a fake token.
 */
export function parsePendingRecruitersResponse(
  raw: unknown
): AdminListParseResult<AdminPendingRecruiter> {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) {
    return {
      status: 'invalid',
      reason: 'Unexpected pending recruiters response envelope from server.',
    };
  }

  const seenIds = new Set<number>();
  const rows: AdminPendingRecruiter[] = [];

  for (const item of raw.data) {
    if (!isRecord(item)) {
      return {
        status: 'invalid',
        reason: 'Malformed pending recruiter record in response.',
      };
    }
    if (!isPositiveSafeInt(item.recruiter_id)) {
      return {
        status: 'invalid',
        reason: 'Invalid recruiter_id in pending recruiters response.',
      };
    }
    if (seenIds.has(item.recruiter_id)) {
      return {
        status: 'invalid',
        reason: 'Duplicate recruiter_id returned in pending recruiters response.',
      };
    }
    seenIds.add(item.recruiter_id);

    const name = normalizeNullableText(item.name);
    const email = normalizeNullableText(item.email);
    const company = normalizeNullableText(item.company);
    const companyEmail = normalizeNullableText(item.company_email);
    const companySize = normalizeNullableText(item.company_size);
    if (!name.ok || !email.ok || !company.ok || !companyEmail.ok || !companySize.ok) {
      return {
        status: 'invalid',
        reason: 'Unexpected field type in pending recruiter record.',
      };
    }

    rows.push({
      recruiter_id: item.recruiter_id,
      name: name.value,
      email: email.value,
      company: company.value,
      company_email: companyEmail.value,
      company_size: companySize.value,
      review_revision: normalizeRecruiterReviewRevision(item.review_revision),
      verification_status: 0,
    });
  }

  // Enforce deterministic ordering by recruiter_id ascending.
  rows.sort((a, b) => a.recruiter_id - b.recruiter_id);
  return { status: 'ok', data: rows };
}

/**
 * Strictly parse GET /admin/recruiters.
 * Read-only directory: intentionally strips review_revision and all unexpected/sensitive fields.
 */
export function parseCurrentRecruitersResponse(
  raw: unknown
): AdminListParseResult<AdminCurrentRecruiter> {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) {
    return {
      status: 'invalid',
      reason: 'Unexpected recruiters directory response envelope from server.',
    };
  }

  const seenIds = new Set<number>();
  const rows: AdminCurrentRecruiter[] = [];

  for (const item of raw.data) {
    if (!isRecord(item)) {
      return {
        status: 'invalid',
        reason: 'Malformed recruiter record in directory response.',
      };
    }
    if (!isPositiveSafeInt(item.recruiter_id)) {
      return {
        status: 'invalid',
        reason: 'Invalid recruiter_id in recruiters directory response.',
      };
    }
    if (seenIds.has(item.recruiter_id)) {
      return {
        status: 'invalid',
        reason: 'Duplicate recruiter_id returned in recruiters directory response.',
      };
    }
    seenIds.add(item.recruiter_id);

    const name = normalizeNullableText(item.name);
    const email = normalizeNullableText(item.email);
    const company = normalizeNullableText(item.company);
    const companyEmail = normalizeNullableText(item.company_email);
    const companySize = normalizeNullableText(item.company_size);
    if (!name.ok || !email.ok || !company.ok || !companyEmail.ok || !companySize.ok) {
      return {
        status: 'invalid',
        reason: 'Unexpected field type in recruiter directory record.',
      };
    }

    let verificationStatus: number | null = null;
    if (item.verification_status !== null && item.verification_status !== undefined) {
      if (
        typeof item.verification_status !== 'number' ||
        !Number.isFinite(item.verification_status) ||
        !Number.isSafeInteger(item.verification_status)
      ) {
        return {
          status: 'invalid',
          reason: 'Invalid verification_status in recruiter directory record.',
        };
      }
      verificationStatus = item.verification_status;
    }

    rows.push({
      recruiter_id: item.recruiter_id,
      name: name.value,
      email: email.value,
      company: company.value,
      company_email: companyEmail.value,
      company_size: companySize.value,
      verification_status: verificationStatus,
      verification_label: mapRecruiterVerificationStatus(verificationStatus),
    });
  }

  rows.sort((a, b) => a.recruiter_id - b.recruiter_id);
  return { status: 'ok', data: rows };
}

export function parseRecruiterMutationResponse(
  raw: unknown,
  fallbackMessage: string
): { status: 'ok'; data: AdminRecruiterMutationResult } | { status: 'invalid'; reason: string } {
  if (!isRecord(raw) || raw.success !== true) {
    return {
      status: 'invalid',
      reason: 'Unexpected response format from recruiter review action.',
    };
  }
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : fallbackMessage;
  return { status: 'ok', data: { success: true, message } };
}

export function filterPendingRecruiters(
  rows: readonly AdminPendingRecruiter[],
  query: string
): AdminPendingRecruiter[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((r) => {
    const fields = [
      r.company,
      r.company_email,
      r.name,
      r.email,
      r.company_size,
      String(r.recruiter_id),
    ];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  });
}

export function getAvailableDirectoryStatuses(
  rows: readonly AdminCurrentRecruiter[]
): RecruiterVerificationCategory[] {
  const present = new Set<RecruiterVerificationCategory>(['Verified']);
  for (const row of rows) {
    present.add(row.verification_label);
  }
  const ordered: RecruiterVerificationCategory[] = [
    'Verified',
    'Pending',
    'Rejected',
    'Unknown',
  ];
  return ordered.filter((s) => present.has(s));
}

export function filterCurrentRecruiters(
  rows: readonly AdminCurrentRecruiter[],
  query: string,
  statusFilter: 'All' | RecruiterVerificationCategory
): AdminCurrentRecruiter[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    const matchesStatus = statusFilter === 'All' || r.verification_label === statusFilter;
    if (!matchesStatus) return false;
    if (!q) return true;
    const fields = [
      r.company,
      r.company_email,
      r.name,
      r.email,
      r.company_size,
      r.verification_label,
      String(r.recruiter_id),
    ];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  });
}

export function formatRecruiterDisplayName(
  company: string | null,
  recruiterId: number
): string {
  return company && company.trim().length > 0
    ? company.trim()
    : `Recruiter profile #${recruiterId}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 8B-4: Pending Job Approvals contracts
// Matches backend/app/routes/admin.py GET /admin/pending-jobs,
// PUT /admin/approve-job/{job_id}, PUT /admin/reject-job/{job_id} exactly.
// ─────────────────────────────────────────────────────────────────────────────

export const JOB_REVIEW_REVISION_PREFIX = 'jv1.';
export const JOB_REVIEW_REVISION_MIN_LEN = 16;
export const JOB_REVIEW_REVISION_MAX_LEN = 128;

export type AdminJobAction = 'approve' | 'reject';

export type JobDeadlineState =
  | { kind: 'none' }
  | { kind: 'valid'; date: string }
  | { kind: 'invalid' };

export interface AdminPendingJob {
  job_id: number;
  recruiter_id: number | null;
  title: string | null;
  description: string | null;
  company: string | null;
  company_email: string | null;
  required_skills: string | null;
  required_skill_level: string | null;
  experience_required: string | null;
  salary: string | null;
  location: string | null;
  job_type: string | null;
  /** Preserved date-only YYYY-MM-DD value when valid, or raw trimmed string when invalid, or null if absent. */
  last_date: string | null;
  deadline_state: JobDeadlineState;
  created_at: string | null;
  status: number;
  recruiter_verification_status: number | null;
  recruiter_verification_label: RecruiterVerificationCategory;
  /** Strictly validated opaque jv1. token, or null if missing/malformed. Never shown in UI. */
  review_revision: string | null;
}

export interface AdminJobMutationResult {
  success: true;
  message: string;
}

/**
 * Validate an opaque server-issued job review revision token structurally
 * (exact prefix + 43-char canonical unpadded URL-safe base64 SHA-256 digest).
 * Never computes HMACs, constructs, trims, or modifies the token.
 */
export function normalizeJobReviewRevision(value: unknown): string | null {
  return isCanonicalRevisionToken(JOB_REVIEW_REVISION_PREFIX, value);
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse a YYYY-MM-DD date-only deadline without timezone conversion.
 */
export function parseJobDeadline(raw: string | null | undefined): JobDeadlineState {
  if (raw === null || raw === undefined) return { kind: 'none' };
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'none' };
  const match = DATE_ONLY_REGEX.exec(trimmed);
  if (!match) return { kind: 'invalid' };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return { kind: 'invalid' };
  // Validate real calendar date using UTC constructor to avoid local DST shifts.
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return { kind: 'invalid' };
  }
  return { kind: 'valid', date: trimmed };
}

function getLocalTodayDateOnly(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Matches backend is_job_deadline_expired(): strictly less than today is expired.
 * Jobs remain open through their stated deadline date; no deadline never expires.
 */
export function isJobDeadlineElapsed(
  deadline: JobDeadlineState,
  todayOverride?: string
): boolean {
  if (deadline.kind !== 'valid') return false;
  const today = todayOverride ?? getLocalTodayDateOnly();
  return deadline.date < today;
}

export function formatJobDeadlineLabel(
  deadline: JobDeadlineState,
  todayOverride?: string
): string {
  if (deadline.kind === 'none') return 'No deadline';
  if (deadline.kind === 'invalid') return 'Invalid deadline date';
  return isJobDeadlineElapsed(deadline, todayOverride)
    ? `${deadline.date} (may have passed — server date is authoritative)`
    : deadline.date;
}

export function formatJobCreatedAt(iso: string | null): string {
  if (!iso) return 'Unavailable';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Unavailable';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}

export function formatJobDisplayTitle(title: string | null, jobId: number): string {
  return title && title.trim().length > 0 ? title.trim() : `Job posting #${jobId}`;
}

export function parseJobSkillsList(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Compute frontend approval blockers mirroring backend PUT /admin/approve-job/{job_id}.
 * Browser-local date elapsed checks are intentionally ADVISORY ONLY (not a hard blocker)
 * because the frontend does not receive an authoritative server date; backend remains
 * final authority and enforces the server-local deadline date on submission.
 */
export function getJobApprovalBlockers(
  job: Pick<
    AdminPendingJob,
    | 'status'
    | 'review_revision'
    | 'recruiter_id'
    | 'recruiter_verification_status'
    | 'recruiter_verification_label'
    | 'deadline_state'
  >,
  _todayOverride?: string
): string[] {
  void _todayOverride;
  const blockers: string[] = [];
  if (job.status !== 0) {
    blockers.push('Only pending jobs can be approved.');
  }
  if (normalizeJobReviewRevision(job.review_revision) === null) {
    blockers.push('A valid job review revision is unavailable — refresh to retry.');
  }
  if (job.recruiter_id === null || job.recruiter_verification_status === null) {
    blockers.push('Associated recruiter profile is missing.');
  } else if (job.recruiter_verification_status !== 1) {
    blockers.push(
      `Recruiter profile is not currently verified (${job.recruiter_verification_label}).`
    );
  }
  if (job.deadline_state.kind === 'invalid') {
    blockers.push('Application deadline date is invalid.');
  }
  return blockers;
}

export function canApprovePendingJob(
  job: Pick<
    AdminPendingJob,
    | 'status'
    | 'review_revision'
    | 'recruiter_id'
    | 'recruiter_verification_status'
    | 'recruiter_verification_label'
    | 'deadline_state'
  >,
  todayOverride?: string
): boolean {
  return getJobApprovalBlockers(job, todayOverride).length === 0;
}

/**
 * Backend explicitly permits rejecting expired pending jobs and jobs whose
 * associated recruiter profile is missing or unverified, as long as status == 0
 * and a valid jv1. review_revision is supplied.
 */
export function canRejectPendingJob(
  job: Pick<AdminPendingJob, 'status' | 'review_revision'>
): boolean {
  return job.status === 0 && normalizeJobReviewRevision(job.review_revision) !== null;
}

/**
 * Strictly parse GET /admin/pending-jobs.
 * Allow-list copies exact 17 supported fields, strips unexpected sensitive fields,
 * and normalizes invalid/missing jv1. review revisions to null so rows remain
 * inspectable with mutations disabled.
 */
export function parsePendingJobsResponse(
  raw: unknown
): AdminListParseResult<AdminPendingJob> {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) {
    return {
      status: 'invalid',
      reason: 'Unexpected pending jobs response envelope from server.',
    };
  }

  const seenIds = new Set<number>();
  const rows: AdminPendingJob[] = [];

  for (const item of raw.data) {
    if (!isRecord(item)) {
      return {
        status: 'invalid',
        reason: 'Malformed pending job record in response.',
      };
    }
    if (!isPositiveSafeInt(item.job_id)) {
      return {
        status: 'invalid',
        reason: 'Invalid job_id in pending jobs response.',
      };
    }
    if (seenIds.has(item.job_id)) {
      return {
        status: 'invalid',
        reason: 'Duplicate job_id returned in pending jobs response.',
      };
    }
    seenIds.add(item.job_id);

    let recruiterId: number | null = null;
    if (item.recruiter_id !== null && item.recruiter_id !== undefined) {
      if (!isPositiveSafeInt(item.recruiter_id)) {
        return {
          status: 'invalid',
          reason: 'Invalid recruiter_id in pending jobs response.',
        };
      }
      recruiterId = item.recruiter_id;
    }

    if (item.status === undefined || item.status === null) {
      return {
        status: 'invalid',
        reason: 'Missing job status in pending jobs response.',
      };
    }
    if (
      typeof item.status !== 'number' ||
      !Number.isFinite(item.status) ||
      !Number.isSafeInteger(item.status)
    ) {
      return {
        status: 'invalid',
        reason: 'Invalid job status in pending jobs response.',
      };
    }
    const statusValue: number = item.status;

    let recruiterVerificationStatus: number | null = null;
    if (
      item.recruiter_verification_status !== null &&
      item.recruiter_verification_status !== undefined
    ) {
      if (
        typeof item.recruiter_verification_status !== 'number' ||
        !Number.isFinite(item.recruiter_verification_status) ||
        !Number.isSafeInteger(item.recruiter_verification_status)
      ) {
        return {
          status: 'invalid',
          reason: 'Invalid recruiter_verification_status in pending jobs response.',
        };
      }
      recruiterVerificationStatus = item.recruiter_verification_status;
    }

    const title = normalizeNullableText(item.title);
    const description = normalizeNullableText(item.description);
    const company = normalizeNullableText(item.company);
    const companyEmail = normalizeNullableText(item.company_email);
    const requiredSkills = normalizeNullableText(item.required_skills);
    const requiredSkillLevel = normalizeNullableText(item.required_skill_level);
    const experienceRequired = normalizeNullableText(item.experience_required);
    const salary = normalizeNullableText(item.salary);
    const location = normalizeNullableText(item.location);
    const jobType = normalizeNullableText(item.job_type);
    const lastDate = normalizeNullableText(item.last_date);
    const createdAt = normalizeNullableText(item.created_at);

    if (
      !title.ok ||
      !description.ok ||
      !company.ok ||
      !companyEmail.ok ||
      !requiredSkills.ok ||
      !requiredSkillLevel.ok ||
      !experienceRequired.ok ||
      !salary.ok ||
      !location.ok ||
      !jobType.ok ||
      !lastDate.ok ||
      !createdAt.ok
    ) {
      return {
        status: 'invalid',
        reason: 'Unexpected field type in pending job record.',
      };
    }

    const deadlineState = parseJobDeadline(lastDate.value);
    const recruiterVerificationLabel: RecruiterVerificationCategory =
      recruiterVerificationStatus === null
        ? 'Unknown'
        : mapRecruiterVerificationStatus(recruiterVerificationStatus);

    rows.push({
      job_id: item.job_id,
      recruiter_id: recruiterId,
      title: title.value,
      description: description.value,
      company: company.value,
      company_email: companyEmail.value,
      required_skills: requiredSkills.value,
      required_skill_level: requiredSkillLevel.value,
      experience_required: experienceRequired.value,
      salary: salary.value,
      location: location.value,
      job_type: jobType.value,
      last_date: lastDate.value,
      deadline_state: deadlineState,
      created_at: createdAt.value,
      status: statusValue,
      recruiter_verification_status: recruiterVerificationStatus,
      recruiter_verification_label: recruiterVerificationLabel,
      review_revision: normalizeJobReviewRevision(item.review_revision),
    });
  }

  // Deterministic ordering by job_id ascending.
  rows.sort((a, b) => a.job_id - b.job_id);
  return { status: 'ok', data: rows };
}

export function parseJobMutationResponse(
  raw: unknown,
  fallbackMessage: string
): { status: 'ok'; data: AdminJobMutationResult } | { status: 'invalid'; reason: string } {
  if (!isRecord(raw) || raw.success !== true) {
    return {
      status: 'invalid',
      reason: 'Unexpected response format from job review action.',
    };
  }
  const message =
    typeof raw.message === 'string' && raw.message.trim().length > 0
      ? raw.message.trim()
      : fallbackMessage;
  return { status: 'ok', data: { success: true, message } };
}

export function filterPendingJobs(
  rows: readonly AdminPendingJob[],
  query: string
): AdminPendingJob[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((j) => {
    const fields = [
      j.title,
      j.company,
      j.company_email,
      j.location,
      j.job_type,
      j.required_skills,
      j.required_skill_level,
      j.experience_required,
      j.salary,
      String(j.job_id),
    ];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Step 8B-5: Read-only Administrator User Directory contracts
// Matches backend/app/routes/admin.py GET /admin/users exactly.
// Note: Legacy hardcoded `status: "Active"` is intentionally omitted/stripped
// because the `users` table has no activation or suspension column.
// ─────────────────────────────────────────────────────────────────────────────

export type AdminUserRoleCategory = 'applicant' | 'recruiter' | 'superadmin' | 'other';
export type AdminEmailVerificationFilter = 'all' | 'verified' | 'unverified' | 'unavailable';

export interface AdminUserDirectoryRecord {
  user_id: number;
  name: string | null;
  email: string | null;
  /** Raw normalized role string when present (never silently reclassified). */
  role: string | null;
  role_category: AdminUserRoleCategory;
  role_label: string;
  /** Factual email verification boolean only; null when unavailable. */
  email_verified: boolean | null;
  /** Raw ISO timestamp string as returned by backend (without inventing timezone). */
  created_at: string | null;
}

export interface AdminUserDirectorySummary {
  returned_total: number;
  applicants: number;
  recruiters: number;
  superadmins: number;
  other_roles: number;
  email_verified: number;
  email_unverified: number;
  email_verification_unavailable: number;
}

export function classifyAdminUserRole(role: string | null): {
  category: AdminUserRoleCategory;
  label: string;
} {
  if (!role) {
    return { category: 'other', label: 'Role unavailable' };
  }
  const normalized = role.trim().toLowerCase();
  if (normalized === 'applicant') {
    return { category: 'applicant', label: 'Applicant' };
  }
  if (normalized === 'recruiter') {
    return { category: 'recruiter', label: 'Recruiter' };
  }
  if (normalized === 'superadmin') {
    return { category: 'superadmin', label: 'Superadmin' };
  }
  return { category: 'other', label: `Unrecognized (${role.trim()})` };
}

export function formatEmailVerificationLabel(value: boolean | null): string {
  if (value === true) return 'Email verified';
  if (value === false) return 'Email not verified';
  return 'Verification status unavailable';
}

/**
 * Format an ISO account creation timestamp without appending a timezone the
 * backend did not provide. Naive timestamps are rendered as calendar date/time
 * read directly from their components to avoid accidental local/UTC shifting;
 * offset/Z-qualified timestamps use Intl.DateTimeFormat safely.
 */
const NAIVE_ISO_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const HAS_TZ_REGEX = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export function formatAccountCreatedAt(raw: string | null): string {
  if (!raw) return 'Unavailable';
  const trimmed = raw.trim();
  if (!trimmed) return 'Unavailable';

  if (HAS_TZ_REGEX.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return 'Unavailable';
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(parsed);
  }

  const naiveMatch = NAIVE_ISO_REGEX.exec(trimmed);
  if (naiveMatch) {
    const year = Number(naiveMatch[1]);
    const month = Number(naiveMatch[2]);
    const day = Number(naiveMatch[3]);
    const hour = Number(naiveMatch[4]);
    const minute = Number(naiveMatch[5]);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
      return 'Unavailable';
    }
    const utcCheck = new Date(Date.UTC(year, month - 1, day, hour, minute));
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() !== month - 1 ||
      utcCheck.getUTCDate() !== day
    ) {
      return 'Unavailable';
    }
    const datePart = new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(utcCheck);
    const timePart = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(utcCheck);
    return `${datePart}, ${timePart}`;
  }

  return 'Unavailable';
}

/**
 * Strictly parse GET /admin/users.
 * Allow-list copies only the 6 factual supported fields and explicitly strips
 * the legacy hardcoded `status: "Active"` plus any unexpected sensitive fields.
 * Never coerces strings/numbers into booleans for `email_verified`.
 */
export function parseAdminUsersResponse(
  raw: unknown
): AdminListParseResult<AdminUserDirectoryRecord> {
  if (!isRecord(raw) || raw.success !== true || !Array.isArray(raw.data)) {
    return {
      status: 'invalid',
      reason: 'Unexpected user directory response envelope from server.',
    };
  }

  const seenIds = new Set<number>();
  const rows: AdminUserDirectoryRecord[] = [];

  for (const item of raw.data) {
    if (!isRecord(item)) {
      return {
        status: 'invalid',
        reason: 'Malformed user account record in response.',
      };
    }
    if (!isPositiveSafeInt(item.user_id)) {
      return {
        status: 'invalid',
        reason: 'Invalid user_id in user directory response.',
      };
    }
    if (seenIds.has(item.user_id)) {
      return {
        status: 'invalid',
        reason: 'Duplicate user_id returned in user directory response.',
      };
    }
    seenIds.add(item.user_id);

    const name = normalizeNullableText(item.name);
    const email = normalizeNullableText(item.email);
    const role = normalizeNullableText(item.role);
    const createdAt = normalizeNullableText(item.created_at);
    if (!name.ok || !email.ok || !role.ok || !createdAt.ok) {
      return {
        status: 'invalid',
        reason: 'Unexpected field type in user directory record.',
      };
    }

    let emailVerified: boolean | null = null;
    if (item.email_verified !== null && item.email_verified !== undefined) {
      if (typeof item.email_verified !== 'boolean') {
        return {
          status: 'invalid',
          reason: 'Invalid email_verified value in user directory response.',
        };
      }
      emailVerified = item.email_verified;
    }

    const classified = classifyAdminUserRole(role.value);
    rows.push({
      user_id: item.user_id,
      name: name.value,
      email: email.value,
      role: role.value,
      role_category: classified.category,
      role_label: classified.label,
      email_verified: emailVerified,
      created_at: createdAt.value,
    });
  }

  // Deterministic ordering by user_id ascending (matching backend).
  rows.sort((a, b) => a.user_id - b.user_id);
  return { status: 'ok', data: rows };
}

export function computeAdminUserDirectorySummary(
  rows: readonly AdminUserDirectoryRecord[]
): AdminUserDirectorySummary {
  const summary: AdminUserDirectorySummary = {
    returned_total: rows.length,
    applicants: 0,
    recruiters: 0,
    superadmins: 0,
    other_roles: 0,
    email_verified: 0,
    email_unverified: 0,
    email_verification_unavailable: 0,
  };
  for (const r of rows) {
    if (r.role_category === 'applicant') summary.applicants += 1;
    else if (r.role_category === 'recruiter') summary.recruiters += 1;
    else if (r.role_category === 'superadmin') summary.superadmins += 1;
    else summary.other_roles += 1;

    if (r.email_verified === true) summary.email_verified += 1;
    else if (r.email_verified === false) summary.email_unverified += 1;
    else summary.email_verification_unavailable += 1;
  }
  return summary;
}

export function getAvailableUserRoleFilters(
  rows: readonly AdminUserDirectoryRecord[]
): AdminUserRoleCategory[] {
  const present = new Set<AdminUserRoleCategory>(['applicant', 'recruiter']);
  for (const r of rows) {
    present.add(r.role_category);
  }
  const ordered: AdminUserRoleCategory[] = ['applicant', 'recruiter', 'superadmin', 'other'];
  return ordered.filter((c) => present.has(c));
}

export function filterAdminUsers(
  rows: readonly AdminUserDirectoryRecord[],
  query: string,
  roleFilter: 'all' | AdminUserRoleCategory,
  verificationFilter: AdminEmailVerificationFilter
): AdminUserDirectoryRecord[] {
  const q = query.trim().toLowerCase();
  return rows.filter((u) => {
    if (roleFilter !== 'all' && u.role_category !== roleFilter) return false;
    if (verificationFilter === 'verified' && u.email_verified !== true) return false;
    if (verificationFilter === 'unverified' && u.email_verified !== false) return false;
    if (verificationFilter === 'unavailable' && u.email_verified !== null) return false;
    if (!q) return true;
    const fields = [u.name, u.email, String(u.user_id)];
    return fields.some((f) => f && f.toLowerCase().includes(q));
  });
}

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxiosError, AxiosHeaders } from 'axios';
import {
  ADMIN_ANALYTICS_METRIC_NOTES,
  ADMIN_APP_STAGE_ORDER,
  ADMIN_JOB_STATUS_ORDER,
  ADMIN_PENDING_ROUTES,
  canApprovePendingJob,
  canRejectPendingJob,
  canReviewPendingRecruiter,
  classifyAdminUserRole,
  computeAdminUserDirectorySummary,
  computeBarPercent,
  filterAdminUsers,
  filterCurrentRecruiters,
  filterPendingJobs,
  filterPendingRecruiters,
  formatAccountCreatedAt,
  formatAdminCount,
  formatEmailVerificationLabel,
  formatJobCreatedAt,
  formatJobDeadlineLabel,
  formatJobDisplayTitle,
  formatRecruiterDisplayName,
  getAdminApplicationStageDistribution,
  getAdminJobDistribution,
  getAdminRoleDistribution,
  getAvailableDirectoryStatuses,
  getAvailableUserRoleFilters,
  getJobApprovalBlockers,
  isAdminAnalyticsAllZero,
  isJobDeadlineElapsed,
  mapRecruiterVerificationStatus,
  normalizeJobReviewRevision,
  normalizeRecruiterReviewRevision,
  parseAdminAnalyticsResponse,
  parseAdminUsersResponse,
  parseCurrentRecruitersResponse,
  parseJobDeadline,
  parseJobMutationResponse,
  parseJobSkillsList,
  parsePendingJobsResponse,
  parsePendingRecruitersResponse,
  parseRecruiterMutationResponse,
} from '../src/types/admin.ts';
import api from '../src/services/api.ts';
import {
  AdminResponseError,
  fetchAdminUsers,
  formatAdminApiError,
  formatAdminDirectoryApiError,
  formatJobMutationError,
  formatRecruiterMutationError,
  isAdminRequestAborted,
  submitJobReviewDecision,
  submitRecruiterReviewDecision,
} from '../src/services/adminService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

function makeValidEnvelope(overrides = {}) {
  return {
    success: true,
    data: {
      total_users: 10,
      total_applicants: 6,
      total_recruiters: 3,
      total_superadmins: 1,
      other_users: 0,
      pending_recruiters: 2,
      pending_jobs: 1,
      total_jobs: 5,
      job_status_counts: {
        'Pending Approval': 1,
        Approved: 2,
        Rejected: 1,
        Closed: 1,
      },
      total_applications: 8,
      application_stage_counts: {
        Pending: 2,
        'ATS Passed': 2,
        Shortlisted: 1,
        Selected: 2,
        Rejected: 1,
      },
      total_interviews: 4,
      active_scheduled_interviews: 1,
      total_hires: 2,
      selected_applications: 2,
      ...overrides,
    },
  };
}

function makeAllZeroEnvelope() {
  return makeValidEnvelope({
    total_users: 0,
    total_applicants: 0,
    total_recruiters: 0,
    total_superadmins: 0,
    other_users: 0,
    pending_recruiters: 0,
    pending_jobs: 0,
    total_jobs: 0,
    job_status_counts: {
      'Pending Approval': 0,
      Approved: 0,
      Rejected: 0,
      Closed: 0,
    },
    total_applications: 0,
    application_stage_counts: {
      Pending: 0,
      'ATS Passed': 0,
      Shortlisted: 0,
      Selected: 0,
      Rejected: 0,
    },
    total_interviews: 0,
    active_scheduled_interviews: 0,
    total_hires: 0,
    selected_applications: 0,
  });
}

describe('types/admin analytics runtime validation', () => {
  it('accepts a valid populated 15-field analytics payload', () => {
    const res = parseAdminAnalyticsResponse(makeValidEnvelope());
    assert.equal(res.status, 'ok');
    assert.equal(res.data.total_users, 10);
    assert.equal(res.data.selected_applications, 2);
    assert.equal(res.data.total_hires, 2);
    assert.equal(isAdminAnalyticsAllZero(res.data), false);
    assert.equal(formatAdminCount(12345), '12,345');
    assert.equal(computeBarPercent(2, 8), 25);
    assert.equal(computeBarPercent(0, 0), 0);
  });

  it('accepts genuine all-zero analytics without treating zero as missing', () => {
    const res = parseAdminAnalyticsResponse(makeAllZeroEnvelope());
    assert.equal(res.status, 'ok');
    assert.equal(isAdminAnalyticsAllZero(res.data), true);
    assert.equal(res.data.total_users, 0);
    assert.equal(res.data.active_scheduled_interviews, 0);
    assert.equal(formatAdminCount(0), '0');
    assert.equal(computeBarPercent(0, 0), 0);
  });

  it('preserves unexpected/legacy job statuses and other_users honestly', () => {
    const res = parseAdminAnalyticsResponse(
      makeValidEnvelope({
        total_users: 12,
        other_users: 2,
        total_jobs: 7,
        job_status_counts: {
          'Pending Approval': 1,
          Approved: 2,
          Rejected: 1,
          Closed: 1,
          Unknown: 1,
          Archived: 1,
        },
        total_applications: 9,
        application_stage_counts: {
          Pending: 2,
          'ATS Passed': 2,
          Shortlisted: 1,
          Selected: 2,
          Rejected: 1,
          LegacyHold: 1,
        },
      })
    );
    assert.equal(res.status, 'ok');

    const roles = getAdminRoleDistribution(res.data);
    assert.equal(roles.length, 4);
    assert.equal(roles[3].key, 'other');
    assert.equal(roles[3].isUnknown, true);
    assert.equal(roles[3].count, 2);

    const jobs = getAdminJobDistribution(res.data);
    assert.equal(jobs.length, 6);
    assert.equal(jobs[4].label, 'Unknown / legacy status');
    assert.equal(jobs[4].isUnknown, true);
    assert.equal(jobs[4].count, 1);
    assert.equal(jobs[5].label, 'Unrecognized (Archived)');
    assert.equal(jobs[5].isUnknown, true);
    assert.equal(jobs[5].count, 1);

    const stages = getAdminApplicationStageDistribution(res.data);
    assert.equal(stages.length, 6);
    assert.equal(stages[5].label, 'Unrecognized (LegacyHold)');
    assert.equal(stages[5].isUnknown, true);
    assert.equal(stages[5].count, 1);
  });

  it('hides other_users row when count is zero', () => {
    const res = parseAdminAnalyticsResponse(makeValidEnvelope());
    assert.equal(res.status, 'ok');
    const roles = getAdminRoleDistribution(res.data);
    assert.equal(roles.length, 3);
    assert.deepEqual(
      roles.map((r) => r.key),
      ['applicant', 'recruiter', 'superadmin']
    );
  });

  it('rejects malformed envelopes', () => {
    assert.equal(parseAdminAnalyticsResponse(null).status, 'invalid');
    assert.equal(parseAdminAnalyticsResponse([]).status, 'invalid');
    assert.equal(parseAdminAnalyticsResponse({ success: false, data: {} }).status, 'invalid');
    assert.equal(parseAdminAnalyticsResponse({ success: true, data: null }).status, 'invalid');
    assert.equal(parseAdminAnalyticsResponse({ success: true, data: [] }).status, 'invalid');
  });

  it('rejects missing required fields and distribution categories', () => {
    const missingField = makeValidEnvelope();
    delete missingField.data.active_scheduled_interviews;
    assert.equal(parseAdminAnalyticsResponse(missingField).status, 'invalid');

    const missingJobStatus = makeValidEnvelope();
    delete missingJobStatus.data.job_status_counts.Closed;
    assert.equal(parseAdminAnalyticsResponse(missingJobStatus).status, 'invalid');

    const missingAppStage = makeValidEnvelope();
    delete missingAppStage.data.application_stage_counts['ATS Passed'];
    assert.equal(parseAdminAnalyticsResponse(missingAppStage).status, 'invalid');

    const nonObjectDist = makeValidEnvelope({ job_status_counts: [] });
    assert.equal(parseAdminAnalyticsResponse(nonObjectDist).status, 'invalid');
  });

  it('rejects invalid types, negative, fractional, and non-finite counts', () => {
    for (const bad of ['10', null, undefined, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, true, {}]) {
      const env = makeValidEnvelope({ total_users: bad });
      assert.equal(
        parseAdminAnalyticsResponse(env).status,
        'invalid',
        `expected invalid for total_users=${String(bad)}`
      );

      const distEnv = makeValidEnvelope();
      distEnv.data.job_status_counts.Approved = bad;
      assert.equal(
        parseAdminAnalyticsResponse(distEnv).status,
        'invalid',
        `expected invalid for job_status_counts.Approved=${String(bad)}`
      );

      const extraEnv = makeValidEnvelope();
      extraEnv.data.application_stage_counts.Unknown = bad;
      assert.equal(
        parseAdminAnalyticsResponse(extraEnv).status,
        'invalid',
        `expected invalid for extra Unknown=${String(bad)}`
      );
    }
  });

  it('reports inconsistent status when role sum does not equal total_users', () => {
    const res = parseAdminAnalyticsResponse(makeValidEnvelope({ total_users: 11 }));
    assert.equal(res.status, 'inconsistent');
    assert.ok(res.issues.some((m) => m.includes('total_users')));
  });

  it('reports inconsistent status when job status sum does not equal total_jobs', () => {
    const res = parseAdminAnalyticsResponse(makeValidEnvelope({ total_jobs: 9 }));
    assert.equal(res.status, 'inconsistent');
    assert.ok(res.issues.some((m) => m.includes('total_jobs')));
  });

  it('reports inconsistent status when pending_jobs disagrees with Pending Approval', () => {
    const res = parseAdminAnalyticsResponse(makeValidEnvelope({ pending_jobs: 3 }));
    assert.equal(res.status, 'inconsistent');
    assert.ok(res.issues.some((m) => m.includes('Pending Approval')));
  });

  it('reports inconsistent status when application stage sum disagrees with total_applications', () => {
    const res = parseAdminAnalyticsResponse(makeValidEnvelope({ total_applications: 99 }));
    assert.equal(res.status, 'inconsistent');
    assert.ok(res.issues.some((m) => m.includes('total_applications')));
  });

  it('reports inconsistent status when total_hires alias or Selected stage disagrees', () => {
    const aliasMismatch = parseAdminAnalyticsResponse(makeValidEnvelope({ total_hires: 5 }));
    assert.equal(aliasMismatch.status, 'inconsistent');
    assert.ok(aliasMismatch.issues.some((m) => m.includes('total_hires')));

    const selectedMismatch = parseAdminAnalyticsResponse(
      makeValidEnvelope({ selected_applications: 3, total_hires: 3 })
    );
    assert.equal(selectedMismatch.status, 'inconsistent');
    assert.ok(selectedMismatch.issues.some((m) => m.includes('Selected stage count')));
  });
});

describe('services/adminService error normalization', () => {
  it('detects cancelled requests safely', () => {
    assert.equal(isAdminRequestAborted({ code: 'ERR_CANCELED' }), true);
    assert.equal(isAdminRequestAborted({ name: 'CanceledError' }), true);
    assert.equal(isAdminRequestAborted({ name: 'AbortError' }), true);
    assert.equal(isAdminRequestAborted(new Error('Network fail')), false);
  });

  it('preserves invalid/inconsistent response messages without falling back to mocks', () => {
    const err = new AdminResponseError('inconsistent', 'Totals mismatched.', ['a != b']);
    const formatted = formatAdminApiError(err);
    assert.equal(formatted.kind, 'inconsistent');
    assert.equal(formatted.status, null);
    assert.equal(formatted.message, 'Totals mismatched.');
    assert.deepEqual(formatted.issues, ['a != b']);
  });

  it('normalizes HTTP 401/403/429/500 and network errors', () => {
    const makeAxiosErr = (status, detail) =>
      new AxiosError(
        'fail',
        status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK',
        { headers: new AxiosHeaders() },
        undefined,
        status
          ? {
              status,
              statusText: 'ERR',
              headers: new AxiosHeaders(),
              config: { headers: new AxiosHeaders() },
              data: detail ? { detail } : {},
            }
          : undefined
      );

    const e401 = formatAdminApiError(makeAxiosErr(401));
    assert.equal(e401.kind, 'auth');
    assert.equal(e401.status, 401);
    assert.match(e401.message, /session|sign in/i);

    const e403 = formatAdminApiError(makeAxiosErr(403));
    assert.equal(e403.kind, 'auth');
    assert.equal(e403.status, 403);
    assert.match(e403.message, /superadmin|permission/i);

    const e429 = formatAdminApiError(makeAxiosErr(429, 'Too many requests.'));
    assert.equal(e429.kind, 'generic');
    assert.equal(e429.status, 429);
    assert.match(e429.message, /too many|wait|retry/i);

    const e500 = formatAdminApiError(makeAxiosErr(500));
    assert.equal(e500.kind, 'server');
    assert.equal(e500.status, 500);
    assert.match(e500.message, /server|try again/i);

    const eNet = formatAdminApiError(makeAxiosErr(undefined));
    assert.equal(eNet.kind, 'network');
    assert.equal(eNet.status, null);
    assert.match(eNet.message, /reach|network|server/i);
  });
});

describe('admin presentation wording and scope guardrails', () => {
  it('preserves canonical status ordering', () => {
    assert.deepEqual(ADMIN_JOB_STATUS_ORDER, [
      'Pending Approval',
      'Approved',
      'Rejected',
      'Closed',
    ]);
    assert.deepEqual(ADMIN_APP_STAGE_ORDER, [
      'Pending',
      'ATS Passed',
      'Shortlisted',
      'Selected',
      'Rejected',
    ]);
  });

  it('uses honest metric labels distinguishing accounts, historical interviews, and selected applications', () => {
    assert.match(ADMIN_ANALYTICS_METRIC_NOTES.totalApplicants, /not applicant profiles/i);
    assert.match(ADMIN_ANALYTICS_METRIC_NOTES.totalRecruiters, /not verified recruiter profiles/i);
    assert.match(ADMIN_ANALYTICS_METRIC_NOTES.totalInterviews, /historical/i);
    assert.match(ADMIN_ANALYTICS_METRIC_NOTES.activeScheduledInterviews, /scheduled time has passed/i);
    assert.match(ADMIN_ANALYTICS_METRIC_NOTES.selectedApplications, /does not confirm employment/i);

    const res = parseAdminAnalyticsResponse(makeValidEnvelope());
    assert.equal(res.status, 'ok');
    const stageLabels = getAdminApplicationStageDistribution(res.data).map((s) => s.label);
    assert.ok(stageLabels.includes('Selected applications'));
    assert.ok(!stageLabels.some((l) => /confirmed hire/i.test(l)));
  });

  it('registers zero remaining pending admin routes with all 8 admin routes live', () => {
    assert.deepEqual(ADMIN_PENDING_ROUTES, []);
  });

  it('enforces preview isolation and avoids confirmed-hire wording in live admin views', () => {
    const appSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/App.tsx'), 'utf8');
    const layoutSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminLayout.tsx'),
      'utf8'
    );
    const dashSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveDashboard.tsx'),
      'utf8'
    );
    const analyticsSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveAnalytics.tsx'),
      'utf8'
    );
    const approvalsSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveRecruiterApprovals.tsx'),
      'utf8'
    );
    const directorySrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveCurrentRecruiters.tsx'),
      'utf8'
    );
    const dialogSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminRecruiterReviewDialog.tsx'),
      'utf8'
    );
    const jobApprovalsSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveJobApprovals.tsx'),
      'utf8'
    );
    const jobDialogSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/components/admin/AdminJobReviewDialog.tsx'),
      'utf8'
    );
    const usersSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/pages/admin/LiveUsersManagement.tsx'),
      'utf8'
    );

    assert.match(
      layoutSrc,
      /import\.meta\.env\.DEV && import\.meta\.env\.VITE_VISUAL_PREVIEW === 'true'/
    );
    for (const p of [
      '/admin/dashboard',
      '/admin/analytics',
      '/admin/recruiter-approvals',
      '/admin/current-recruiters',
      '/admin/job-approvals',
      '/admin/users-management',
      '/admin/question-bank',
      '/admin/coding-questions',
    ]) {
      assert.match(appSrc, new RegExp(`path="${p}"[\\s\\S]*?allowedRoles=\\{\\['superadmin'\\]\\}`));
    }
    assert.ok(!/ADMIN_PENDING_ROUTES\.map/.test(appSrc));
    assert.ok(!/AdminPendingNotice/.test(appSrc));
    assert.match(appSrc, /\.\/pages\/admin\/LiveDashboard/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveAnalytics/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveRecruiterApprovals/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveCurrentRecruiters/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveJobApprovals/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveUsersManagement/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveQuestionBank/);
    assert.match(appSrc, /\.\/pages\/admin\/LiveCodingQuestions/);

    // Live modules must never import chart.js, AdminDataContext, or preview fixtures,
    // use dangerouslySetInnerHTML, persist review data, or expose unsupported actions.
    for (const [name, src] of [
      ['LiveDashboard', dashSrc],
      ['LiveAnalytics', analyticsSrc],
      ['LiveRecruiterApprovals', approvalsSrc],
      ['LiveCurrentRecruiters', directorySrc],
      ['AdminRecruiterReviewDialog', dialogSrc],
      ['LiveJobApprovals', jobApprovalsSrc],
      ['AdminJobReviewDialog', jobDialogSrc],
      ['LiveUsersManagement', usersSrc],
    ]) {
      assert.ok(!/chart\.js|react-chartjs-2/.test(src), `${name} must not import chart.js`);
      assert.ok(!/AdminDataContext/.test(src), `${name} must not import AdminDataContext`);
      assert.ok(!/dangerouslySetInnerHTML/.test(src), `${name} must not use dangerouslySetInnerHTML`);
      assert.ok(!/confirmed hires?/i.test(src), `${name} must not use confirmed hire wording`);
      assert.ok(!/localStorage|sessionStorage/.test(src), `${name} must not use browser storage`);
    }

    // Approvals must guard rapid duplicates and handle uncertain/conflict states with refresh.
    assert.match(approvalsSrc, /mutationInFlightRef\.current/);
    assert.match(approvalsSrc, /succeeded_refresh_failed/);
    assert.match(approvalsSrc, /stale_refresh_failed/);
    assert.match(jobApprovalsSrc, /mutationInFlightRef\.current/);
    assert.match(jobApprovalsSrc, /succeeded_refresh_failed/);
    assert.match(jobApprovalsSrc, /stale_refresh_failed/);
    // Directory must remain read-only without suspension/deletion/revocation buttons.
    assert.ok(!/onClick=.*suspend|onClick=.*reactivate|onClick=.*delete|onClick=.*revoke/i.test(directorySrc));
    assert.ok(!/\/admin\/approve-recruiter|\/admin\/reject-recruiter/.test(directorySrc));
    // Users directory must remain strictly read-only with no mutation calls, action handlers, or legacy Active label.
    assert.ok(!/api\.(post|put|patch|delete)/i.test(usersSrc));
    assert.ok(!/toggleStatus|onClick=.*(suspend|delete|ban|unlock|resetPassword|impersonate|revoke|export)/i.test(usersSrc));
    assert.ok(!/>\s*(Suspend|Reactivate|Delete|Ban|Unlock|Reset password|Export|Impersonate|Edit role)\s*</i.test(usersSrc));
    assert.ok(!/>\s*Active\s*</.test(usersSrc));
    assert.match(usersSrc, /non-superadmin/i);
    assert.match(usersSrc, /do not represent total platform accounts/i);
    // Dialogs must never visibly interpolate review revision tokens.
    assert.ok(!/\{recruiter\.review_revision\}/.test(dialogSrc));
    assert.ok(!/\{job\.review_revision\}/.test(jobDialogSrc));
    assert.match(dialogSrc, /role="dialog"/);
    assert.match(dialogSrc, /aria-modal="true"/);
    assert.match(dialogSrc, /cancelBtnRef\.current\?\.focus\(\)/);
    assert.match(jobDialogSrc, /role="dialog"/);
    assert.match(jobDialogSrc, /aria-modal="true"/);
    assert.match(jobDialogSrc, /cancelBtnRef\.current\?\.focus\(\)/);
    assert.match(jobDialogSrc, /fallbackFocusRef/);
    // Dashboard must reflect live Job Approvals link.
    assert.match(dashSrc, /Review pending jobs/);
    assert.ok(!/Integration pending \(Step 8B-4\)/i.test(dashSrc));
  });

  it('keeps VITE_PUBLIC_PORTFOLIO_DEMO strictly opt-in and isolated from live auth and production builds', () => {
    const repoRoot = path.resolve(FRONTEND_ROOT, '..');
    const demoSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/lib/demoMode.ts'),
      'utf8'
    );
    const appSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/App.tsx'), 'utf8');
    const authCtxSrc = fs.readFileSync(
      path.join(FRONTEND_ROOT, 'src/context/AuthContext.tsx'),
      'utf8'
    );

    assert.match(demoSrc, /import\.meta\.env\.VITE_PUBLIC_PORTFOLIO_DEMO === 'true'/);
    assert.match(appSrc, /isPublicPortfolioDemoEnabled\(\)/);
    assert.match(authCtxSrc, /isPublicPortfolioDemoEnabled\(\)/);

    for (const relPath of [
      'frontend/Dockerfile',
      'frontend/.env.example',
      'docker-compose.prod.yml',
      '.github/workflows/ci.yml',
    ]) {
      const content = fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
      assert.ok(
        !/VITE_PUBLIC_PORTFOLIO_DEMO\s*[:=]\s*["']?true/i.test(content),
        `${relPath} must never enable VITE_PUBLIC_PORTFOLIO_DEMO`
      );
    }
  });
});

const SAMPLE_RV1 = `rv1.${'A'.repeat(43)}`;
const SAMPLE_JV1 = `jv1.${'B'.repeat(42)}A`;

describe('types/admin recruiter approvals & directory validation', () => {
  it('validates canonical 43-char base64url rv1. review revisions and rejects malformed/jv1./whitespace/noncanonical tokens', () => {
    assert.equal(normalizeRecruiterReviewRevision(SAMPLE_RV1), SAMPLE_RV1);
    assert.equal(normalizeRecruiterReviewRevision(`  ${SAMPLE_RV1}  `), null);
    assert.equal(normalizeRecruiterReviewRevision(SAMPLE_JV1), null);
    assert.equal(normalizeRecruiterReviewRevision('rv1.short'), null);
    assert.equal(normalizeRecruiterReviewRevision(`rv1.${'A'.repeat(42)}`), null);
    assert.equal(normalizeRecruiterReviewRevision(`rv1.${'A'.repeat(44)}`), null);
    assert.equal(normalizeRecruiterReviewRevision(`rv1.${'Z'.repeat(43)}`), null); // non-canonical trailing padding bits
    assert.equal(normalizeRecruiterReviewRevision(`rv1.${'A'.repeat(40)}!@#`), null);
    assert.equal(normalizeRecruiterReviewRevision(`rv1.${'a'.repeat(130)}`), null);
    assert.equal(normalizeRecruiterReviewRevision('rv1.has space inside token'), null);
    assert.equal(normalizeRecruiterReviewRevision('rv1.has\nnewlineinside123'), null);
    assert.equal(normalizeRecruiterReviewRevision(''), null);
    assert.equal(normalizeRecruiterReviewRevision(null), null);
    assert.equal(normalizeRecruiterReviewRevision(12345), null);
  });

  it('parses valid pending recruiter rows, sorts deterministically, and strips sensitive fields', () => {
    const res = parsePendingRecruitersResponse({
      success: true,
      data: [
        {
          recruiter_id: 7,
          name: 'Second User',
          email: 'second@example.com',
          company: 'Beta Co',
          company_email: 'hr@beta.example',
          company_size: null,
          review_revision: SAMPLE_RV1,
          password: 'SECRET_PASSWORD_HASH',
          password_hash: 'SECRET_HASH',
          token: 'SECRET_TOKEN',
          resume_path: '/var/private/a.pdf',
        },
        {
          recruiter_id: 2,
          name: null,
          email: null,
          company: 'Alpha Co',
          company_email: 'hr@alpha.example',
          company_size: '11-50',
          review_revision: SAMPLE_JV1, // wrong prefix -> normalized to null
        },
      ],
    });
    assert.equal(res.status, 'ok');
    assert.equal(res.data.length, 2);
    assert.equal(res.data[0].recruiter_id, 2);
    assert.equal(res.data[0].review_revision, null);
    assert.equal(canReviewPendingRecruiter(res.data[0]), false);
    assert.equal(res.data[1].recruiter_id, 7);
    assert.equal(res.data[1].company_size, null);
    assert.equal(canReviewPendingRecruiter(res.data[1]), true);
    assert.equal('password' in res.data[1], false);
    assert.equal('password_hash' in res.data[1], false);
    assert.equal('token' in res.data[1], false);
    assert.equal('resume_path' in res.data[1], false);
    assert.equal(formatRecruiterDisplayName(null, 99), 'Recruiter profile #99');
  });

  it('handles empty pending and directory lists honestly', () => {
    const pending = parsePendingRecruitersResponse({ success: true, data: [] });
    assert.equal(pending.status, 'ok');
    assert.deepEqual(pending.data, []);

    const dir = parseCurrentRecruitersResponse({ success: true, data: [] });
    assert.equal(dir.status, 'ok');
    assert.deepEqual(dir.data, []);
  });

  it('rejects malformed envelopes, invalid IDs, duplicate IDs, and bad field types', () => {
    assert.equal(parsePendingRecruitersResponse(null).status, 'invalid');
    assert.equal(parsePendingRecruitersResponse({ success: false, data: [] }).status, 'invalid');
    assert.equal(parsePendingRecruitersResponse({ success: true, data: {} }).status, 'invalid');

    for (const badId of [0, -1, 1.5, '3', null, Number.NaN]) {
      assert.equal(
        parsePendingRecruitersResponse({
          success: true,
          data: [{ recruiter_id: badId, company: 'X' }],
        }).status,
        'invalid'
      );
      assert.equal(
        parseCurrentRecruitersResponse({
          success: true,
          data: [{ recruiter_id: badId, company: 'X', verification_status: 1 }],
        }).status,
        'invalid'
      );
    }

    assert.equal(
      parsePendingRecruitersResponse({
        success: true,
        data: [
          { recruiter_id: 5, company: 'A', review_revision: SAMPLE_RV1 },
          { recruiter_id: 5, company: 'B', review_revision: SAMPLE_RV1 },
        ],
      }).status,
      'invalid'
    );

    assert.equal(
      parsePendingRecruitersResponse({
        success: true,
        data: [{ recruiter_id: 5, company: 123 }],
      }).status,
      'invalid'
    );

    assert.equal(
      parseCurrentRecruitersResponse({
        success: true,
        data: [{ recruiter_id: 5, company: 'A', verification_status: '1' }],
      }).status,
      'invalid'
    );
  });

  it('parses current recruiters read-only, maps statuses safely, and strips review_revision', () => {
    const res = parseCurrentRecruitersResponse({
      success: true,
      data: [
        {
          recruiter_id: 12,
          name: 'Verified Owner',
          email: 'owner@example.com',
          company: 'Verified Org',
          company_email: 'jobs@verified.example',
          company_size: '51-200',
          verification_status: 1,
          status: 'Active',
          review_revision: SAMPLE_RV1,
          password: 'SECRET',
        },
        {
          recruiter_id: 15,
          name: 'Unknown Rec',
          email: 'u@example.com',
          company: 'Legacy Org',
          company_email: 'hr@legacy.example',
          company_size: null,
          verification_status: 99,
        },
      ],
    });
    assert.equal(res.status, 'ok');
    assert.equal(res.data[0].verification_label, 'Verified');
    assert.equal(res.data[1].verification_label, 'Unknown');
    assert.equal('review_revision' in res.data[0], false);
    assert.equal('status' in res.data[0], false);
    assert.equal('password' in res.data[0], false);

    assert.equal(mapRecruiterVerificationStatus(0), 'Pending');
    assert.equal(mapRecruiterVerificationStatus(1), 'Verified');
    assert.equal(mapRecruiterVerificationStatus(2), 'Rejected');
    assert.equal(mapRecruiterVerificationStatus(null), 'Unknown');

    assert.deepEqual(getAvailableDirectoryStatuses(res.data), ['Verified', 'Unknown']);
    assert.equal(filterCurrentRecruiters(res.data, 'legacy', 'All').length, 1);
    assert.equal(filterCurrentRecruiters(res.data, '', 'Unknown').length, 1);
    assert.equal(filterCurrentRecruiters(res.data, '', 'Rejected').length, 0);
  });

  it('filters pending recruiters across real fields only', () => {
    const parsed = parsePendingRecruitersResponse({
      success: true,
      data: [
        {
          recruiter_id: 1,
          name: 'Alice Contact',
          email: 'alice.acct@example.com',
          company: 'Delta Systems',
          company_email: 'hiring@delta.example',
          company_size: '11-50',
          review_revision: SAMPLE_RV1,
        },
        {
          recruiter_id: 2,
          name: 'Bob Contact',
          email: 'bob.acct@example.com',
          company: 'Epsilon Labs',
          company_email: 'jobs@epsilon.example',
          company_size: null,
          review_revision: SAMPLE_RV1,
        },
      ],
    });
    assert.equal(parsed.status, 'ok');
    assert.equal(filterPendingRecruiters(parsed.data, 'alice.acct').length, 1);
    assert.equal(filterPendingRecruiters(parsed.data, 'hiring@delta').length, 1);
    assert.equal(filterPendingRecruiters(parsed.data, 'epsilon').length, 1);
    assert.equal(filterPendingRecruiters(parsed.data, '11-50').length, 1);
    assert.equal(filterPendingRecruiters(parsed.data, 'missing').length, 0);
  });

  it('validates mutation response envelopes and enforces revision permissions', () => {
    assert.equal(
      parseRecruiterMutationResponse({ success: true, message: 'Approved' }, 'Fallback').status,
      'ok'
    );
    assert.equal(
      parseRecruiterMutationResponse({ success: false, message: 'No' }, 'Fallback').status,
      'invalid'
    );
    assert.equal(
      canReviewPendingRecruiter({ verification_status: 0, review_revision: SAMPLE_RV1 }),
      true
    );
    assert.equal(
      canReviewPendingRecruiter({ verification_status: 0, review_revision: null }),
      false
    );
    assert.equal(
      canReviewPendingRecruiter({ verification_status: 1, review_revision: SAMPLE_RV1 }),
      false
    );
    assert.equal(
      canReviewPendingRecruiter({ verification_status: 2, review_revision: SAMPLE_RV1 }),
      false
    );
  });
});

describe('services/adminService recruiter mutations and error handling', () => {
  it('submits the exact captured rv1. revision and never retries or falls back without revision', async () => {
    const calls = [];
    const originalPut = api.put;
    api.put = async (url, body) => {
      calls.push({ url, body });
      return { data: { success: true, message: 'Recruiter approved successfully' } };
    };
    try {
      const ok = await submitRecruiterReviewDecision({
        recruiterId: 42,
        action: 'approve',
        reviewRevision: SAMPLE_RV1,
      });
      assert.equal(ok.success, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, '/admin/approve-recruiter/42');
      assert.deepEqual(calls[0].body, { review_revision: SAMPLE_RV1 });

      // Must reject missing/invalid/jv1. revision without calling api.put
      await assert.rejects(() =>
        submitRecruiterReviewDecision({
          recruiterId: 42,
          action: 'reject',
          reviewRevision: null,
        })
      );
      await assert.rejects(() =>
        submitRecruiterReviewDecision({
          recruiterId: 42,
          action: 'reject',
          reviewRevision: SAMPLE_JV1,
        })
      );
      await assert.rejects(() =>
        submitRecruiterReviewDecision({
          recruiterId: 0,
          action: 'approve',
          reviewRevision: SAMPLE_RV1,
        })
      );
      assert.equal(calls.length, 1);
    } finally {
      api.put = originalPut;
    }
  });

  it('classifies mutation errors accurately and redacts token fragments', () => {
    const makeErr = (status, detail, code) =>
      new AxiosError(
        'fail',
        code ?? (status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK'),
        { headers: new AxiosHeaders() },
        undefined,
        status
          ? {
              status,
              statusText: 'ERR',
              headers: new AxiosHeaders(),
              config: { headers: new AxiosHeaders() },
              data: detail ? { detail } : {},
            }
          : undefined
      );

    const e400 = formatRecruiterMutationError(makeErr(400), 'approve');
    assert.equal(e400.kind, 'invalid_revision');
    assert.equal(e400.requiresRefresh, true);
    assert.equal(e400.lockRecord, true);

    const e401 = formatRecruiterMutationError(makeErr(401), 'approve');
    assert.equal(e401.kind, 'auth');

    const e403 = formatRecruiterMutationError(makeErr(403), 'reject');
    assert.equal(e403.kind, 'auth');

    const e404 = formatRecruiterMutationError(makeErr(404), 'reject');
    assert.equal(e404.kind, 'not_found');
    assert.equal(e404.requiresRefresh, true);

    const e409 = formatRecruiterMutationError(makeErr(409), 'approve');
    assert.equal(e409.kind, 'conflict');
    assert.equal(e409.requiresRefresh, true);
    assert.equal(e409.lockRecord, true);

    const e422 = formatRecruiterMutationError(
      makeErr(422, `Invalid token ${SAMPLE_RV1}`),
      'approve'
    );
    assert.equal(e422.kind, 'validation');
    assert.ok(!e422.message.includes(SAMPLE_RV1));

    const e429 = formatRecruiterMutationError(makeErr(429), 'approve');
    assert.equal(e429.kind, 'rate_limit');
    assert.equal(e429.requiresRefresh, false);

    const e500 = formatRecruiterMutationError(makeErr(500), 'reject');
    assert.equal(e500.kind, 'uncertain');
    assert.equal(e500.requiresRefresh, true);
    assert.equal(e500.lockRecord, true);

    const eNet = formatRecruiterMutationError(makeErr(undefined), 'approve');
    assert.equal(eNet.kind, 'uncertain');
    assert.equal(eNet.requiresRefresh, true);
    assert.equal(eNet.lockRecord, true);

    const eAbort = formatRecruiterMutationError({ code: 'ERR_CANCELED' }, 'approve');
    assert.equal(eAbort.kind, 'uncertain');
    assert.equal(eAbort.lockRecord, true);

    const eBadEnv = formatRecruiterMutationError(
      new AdminResponseError('invalid', 'Bad envelope'),
      'approve'
    );
    assert.equal(eBadEnv.kind, 'uncertain');
    assert.equal(eBadEnv.lockRecord, true);

    const dirErr = formatAdminDirectoryApiError(makeErr(500), 'pending recruiter reviews');
    assert.equal(dirErr.kind, 'server');
    assert.match(dirErr.message, /pending recruiter reviews/i);
  });
});

function makePendingJobRaw(overrides = {}) {
  return {
    job_id: 10,
    recruiter_id: 3,
    title: 'Backend Engineer',
    description: 'Build FastAPI services.',
    company: 'Quartz Verified Corp',
    company_email: 'jobs@quartz.example',
    required_skills: 'Python, SQL, FastAPI',
    required_skill_level: 'Intermediate',
    experience_required: '2-4 years',
    salary: '$90k-$120k',
    location: 'Remote',
    job_type: 'Full-time',
    last_date: '2099-12-31',
    created_at: '2026-12-01T10:30:00',
    status: 0,
    recruiter_verification_status: 1,
    review_revision: SAMPLE_JV1,
    ...overrides,
  };
}

describe('types/admin job approvals validation and deadline semantics', () => {
  it('validates canonical 43-char base64url jv1. job review revisions and rejects rv1./malformed/whitespace/noncanonical tokens', () => {
    assert.equal(normalizeJobReviewRevision(SAMPLE_JV1), SAMPLE_JV1);
    assert.equal(normalizeJobReviewRevision(`  ${SAMPLE_JV1}  `), null);
    assert.equal(normalizeJobReviewRevision(SAMPLE_RV1), null);
    assert.equal(normalizeJobReviewRevision('jv1.short'), null);
    assert.equal(normalizeJobReviewRevision(`jv1.${'B'.repeat(42)}`), null);
    assert.equal(normalizeJobReviewRevision(`jv1.${'Z'.repeat(43)}`), null); // non-canonical trailing padding bits
    assert.equal(normalizeJobReviewRevision(`jv1.${'B'.repeat(40)}!@#`), null);
    assert.equal(normalizeJobReviewRevision(`jv1.${'a'.repeat(130)}`), null);
    assert.equal(normalizeJobReviewRevision('jv1.has space inside token'), null);
    assert.equal(normalizeJobReviewRevision('jv1.has\ttabinside12345'), null);
    assert.equal(normalizeJobReviewRevision(null), null);
    assert.equal(normalizeJobReviewRevision(42), null);
  });

  it('parses date-only deadlines without timezone shift and detects elapsed dates', () => {
    assert.deepEqual(parseJobDeadline(null), { kind: 'none' });
    assert.deepEqual(parseJobDeadline('   '), { kind: 'none' });
    assert.deepEqual(parseJobDeadline('2026-12-22'), { kind: 'valid', date: '2026-12-22' });
    assert.deepEqual(parseJobDeadline('2026-02-30'), { kind: 'invalid' });
    assert.deepEqual(parseJobDeadline('12/22/2026'), { kind: 'invalid' });

    const dl = parseJobDeadline('2026-12-21');
    assert.equal(isJobDeadlineElapsed(dl, '2026-12-22'), true);
    assert.equal(isJobDeadlineElapsed(dl, '2026-12-21'), false); // open through deadline date
    assert.equal(isJobDeadlineElapsed(dl, '2026-12-20'), false);
    assert.equal(
      formatJobDeadlineLabel(dl, '2026-12-22'),
      '2026-12-21 (may have passed — server date is authoritative)'
    );
    assert.equal(formatJobDeadlineLabel(dl, '2026-12-21'), '2026-12-21');
    assert.equal(formatJobDeadlineLabel({ kind: 'none' }, '2026-12-22'), 'No deadline');
    assert.equal(formatJobDeadlineLabel({ kind: 'invalid' }, '2026-12-22'), 'Invalid deadline date');
    assert.equal(formatJobCreatedAt(null), 'Unavailable');
    assert.equal(formatJobCreatedAt('not-a-date'), 'Unavailable');
    assert.notEqual(formatJobCreatedAt('2026-12-01T10:30:00'), 'Unavailable');
    assert.deepEqual(parseJobSkillsList('Python, , SQL, FastAPI'), ['Python', 'SQL', 'FastAPI']);
    assert.equal(formatJobDisplayTitle(null, 88), 'Job posting #88');
  });

  it('parses valid pending jobs, handles nullable fields, sorts deterministically, and strips secrets', () => {
    const res = parsePendingJobsResponse({
      success: true,
      data: [
        makePendingJobRaw({
          job_id: 25,
          password: 'SECRET',
          password_hash: 'SECRET_HASH',
          token: 'SECRET_TOKEN',
          resume_path: '/private/resume.pdf',
          review_revision: SAMPLE_JV1,
        }),
        makePendingJobRaw({
          job_id: 4,
          recruiter_id: null,
          company: null,
          company_email: null,
          salary: null,
          location: null,
          last_date: null,
          created_at: null,
          recruiter_verification_status: null,
          review_revision: SAMPLE_RV1, // wrong prefix -> normalized to null
        }),
      ],
    });
    assert.equal(res.status, 'ok');
    assert.equal(res.data.length, 2);
    assert.equal(res.data[0].job_id, 4);
    assert.equal(res.data[0].review_revision, null);
    assert.equal(res.data[0].recruiter_verification_label, 'Unknown');
    assert.deepEqual(res.data[0].deadline_state, { kind: 'none' });
    assert.equal(res.data[1].job_id, 25);
    assert.equal('password' in res.data[1], false);
    assert.equal('password_hash' in res.data[1], false);
    assert.equal('token' in res.data[1], false);
    assert.equal('resume_path' in res.data[1], false);
  });

  it('rejects malformed envelopes, invalid/duplicate job IDs, and bad status types', () => {
    assert.equal(parsePendingJobsResponse(null).status, 'invalid');
    assert.equal(parsePendingJobsResponse({ success: false, data: [] }).status, 'invalid');
    assert.equal(parsePendingJobsResponse({ success: true, data: {} }).status, 'invalid');
    assert.equal(
      parsePendingJobsResponse({ success: true, data: [makePendingJobRaw({ job_id: 0 })] }).status,
      'invalid'
    );
    assert.equal(
      parsePendingJobsResponse({ success: true, data: [makePendingJobRaw({ job_id: -5 })] }).status,
      'invalid'
    );
    assert.equal(
      parsePendingJobsResponse({ success: true, data: [makePendingJobRaw({ job_id: '10' })] }).status,
      'invalid'
    );
    assert.equal(
      parsePendingJobsResponse({
        success: true,
        data: [makePendingJobRaw({ job_id: 5 }), makePendingJobRaw({ job_id: 5 })],
      }).status,
      'invalid'
    );
    assert.equal(
      parsePendingJobsResponse({
        success: true,
        data: [makePendingJobRaw({ status: '0' })],
      }).status,
      'invalid'
    );
    assert.equal(
      parsePendingJobsResponse({
        success: true,
        data: [makePendingJobRaw({ recruiter_verification_status: '1' })],
      }).status,
      'invalid'
    );
  });

  it('enforces approval prerequisites while allowing reject on expired/unverified pending jobs', () => {
    const parsed = parsePendingJobsResponse({
      success: true,
      data: [
        makePendingJobRaw({ job_id: 1 }),
        makePendingJobRaw({ job_id: 2, recruiter_verification_status: 0 }),
        makePendingJobRaw({ job_id: 3, recruiter_id: null, recruiter_verification_status: null }),
        makePendingJobRaw({ job_id: 4, last_date: '2026-01-01' }),
        makePendingJobRaw({ job_id: 5, last_date: 'not-a-date' }),
        makePendingJobRaw({ job_id: 6, review_revision: null }),
        makePendingJobRaw({ job_id: 7, status: 1 }),
      ],
    });
    assert.equal(parsed.status, 'ok');
    const [ok, unverifiedRec, missingRec, expired, badDate, missingRev, nonPending] = parsed.data;
    const today = '2026-12-22';

    assert.equal(canApprovePendingJob(ok, today), true);
    assert.equal(canRejectPendingJob(ok), true);

    assert.equal(canApprovePendingJob(unverifiedRec, today), false);
    assert.ok(getJobApprovalBlockers(unverifiedRec, today).some((b) => /not currently verified/i.test(b)));
    assert.equal(canRejectPendingJob(unverifiedRec), true);

    assert.equal(canApprovePendingJob(missingRec, today), false);
    assert.ok(getJobApprovalBlockers(missingRec, today).some((b) => /missing/i.test(b)));
    assert.equal(canRejectPendingJob(missingRec), true);

    // Browser-local elapsed date is advisory only (does NOT hard-disable Approve),
    // because authoritative deadline enforcement uses the server-local date.
    assert.equal(isJobDeadlineElapsed(expired.deadline_state, today), true);
    assert.equal(canApprovePendingJob(expired, today), true);
    assert.equal(canRejectPendingJob(expired), true);

    assert.equal(canApprovePendingJob(badDate, today), false);
    assert.ok(getJobApprovalBlockers(badDate, today).some((b) => /invalid/i.test(b)));
    assert.equal(canRejectPendingJob(badDate), true);

    assert.equal(canApprovePendingJob(missingRev, today), false);
    assert.equal(canRejectPendingJob(missingRev), false);

    assert.equal(canApprovePendingJob(nonPending, today), false);
    assert.equal(canRejectPendingJob(nonPending), false);
  });

  it('filters pending jobs across supported fields and validates mutation envelopes', () => {
    const parsed = parsePendingJobsResponse({
      success: true,
      data: [
        makePendingJobRaw({ job_id: 1, title: 'Platform Architect', location: 'Bengaluru', required_skills: 'Kubernetes, Go' }),
        makePendingJobRaw({ job_id: 2, title: 'Data Analyst', company: 'Northstar Analytics', location: 'Remote', required_skills: 'SQL' }),
      ],
    });
    assert.equal(parsed.status, 'ok');
    assert.equal(filterPendingJobs(parsed.data, 'kubernetes').length, 1);
    assert.equal(filterPendingJobs(parsed.data, 'northstar').length, 1);
    assert.equal(filterPendingJobs(parsed.data, 'bengaluru').length, 1);
    assert.equal(filterPendingJobs(parsed.data, 'nonexistent').length, 0);
    assert.equal(parseJobMutationResponse({ success: true, message: 'OK' }, 'f').status, 'ok');
    assert.equal(parseJobMutationResponse({ success: false }, 'f').status, 'invalid');
  });
});

describe('services/adminService job mutations and error handling', () => {
  it('submits exact captured jv1. revision and rejects rv1./missing/invalid IDs without calling api.put', async () => {
    const calls = [];
    const originalPut = api.put;
    api.put = async (url, body) => {
      calls.push({ url, body });
      return { data: { success: true, message: 'Job approved successfully' } };
    };
    try {
      const ok = await submitJobReviewDecision({
        jobId: 19,
        action: 'approve',
        reviewRevision: SAMPLE_JV1,
      });
      assert.equal(ok.success, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, '/admin/approve-job/19');
      assert.deepEqual(calls[0].body, { review_revision: SAMPLE_JV1 });

      await assert.rejects(() =>
        submitJobReviewDecision({ jobId: 19, action: 'approve', reviewRevision: SAMPLE_RV1 })
      );
      await assert.rejects(() =>
        submitJobReviewDecision({ jobId: 19, action: 'reject', reviewRevision: null })
      );
      await assert.rejects(() =>
        submitJobReviewDecision({ jobId: 0, action: 'reject', reviewRevision: SAMPLE_JV1 })
      );
      assert.equal(calls.length, 1);
    } finally {
      api.put = originalPut;
    }
  });

  it('classifies job mutation errors and redacts token fragments', () => {
    const makeErr = (status, detail) =>
      new AxiosError(
        'fail',
        status ? 'ERR_BAD_RESPONSE' : 'ERR_NETWORK',
        { headers: new AxiosHeaders() },
        undefined,
        status
          ? {
              status,
              statusText: 'ERR',
              headers: new AxiosHeaders(),
              config: { headers: new AxiosHeaders() },
              data: detail ? { detail } : {},
            }
          : undefined
      );

    assert.equal(formatJobMutationError(makeErr(400), 'approve').kind, 'invalid_revision');
    assert.equal(formatJobMutationError(makeErr(401), 'approve').kind, 'auth');
    assert.equal(formatJobMutationError(makeErr(403), 'approve').kind, 'auth');
    assert.equal(formatJobMutationError(makeErr(404), 'reject').kind, 'not_found');

    const e409 = formatJobMutationError(
      makeErr(409, 'Cannot approve job because its application deadline has passed.'),
      'approve'
    );
    assert.equal(e409.kind, 'conflict');
    assert.equal(e409.requiresRefresh, true);
    assert.equal(e409.lockRecord, true);
    assert.match(e409.message, /deadline has passed/i);

    const e422 = formatJobMutationError(makeErr(422, `Bad token ${SAMPLE_JV1}`), 'reject');
    assert.equal(e422.kind, 'validation');
    assert.ok(!e422.message.includes(SAMPLE_JV1));

    assert.equal(formatJobMutationError(makeErr(429), 'approve').kind, 'rate_limit');
    assert.equal(formatJobMutationError(makeErr(500), 'approve').kind, 'uncertain');
    assert.equal(formatJobMutationError(makeErr(undefined), 'reject').kind, 'uncertain');
    assert.equal(formatJobMutationError({ code: 'ERR_CANCELED' }, 'approve').kind, 'uncertain');
    assert.equal(
      formatJobMutationError(new AdminResponseError('invalid', 'Bad envelope'), 'reject').kind,
      'uncertain'
    );
  });
});

function makeAdminUserRaw(overrides = {}) {
  return {
    user_id: 1,
    name: 'Synthetic Applicant',
    email: 'applicant@example.com',
    role: 'applicant',
    email_verified: true,
    created_at: '2026-12-01T09:15:00',
    status: 'Active',
    ...overrides,
  };
}

describe('types/admin read-only user directory validation and filtering', () => {
  it('parses valid records, sorts deterministically, strips legacy Active status and secrets', () => {
    const res = parseAdminUsersResponse({
      success: true,
      data: [
        makeAdminUserRaw({
          user_id: 12,
          name: 'Recruiter User',
          email: 'recruiter@example.com',
          role: 'recruiter',
          email_verified: false,
          password: 'SECRET_PASSWORD',
          password_hash: 'SECRET_HASH',
          refresh_token: 'SECRET_REFRESH',
          verification_token: 'SECRET_VERIFY',
          reset_token: 'SECRET_RESET',
          resume_path: '/private/r.pdf',
          behavioral_score: 99,
          status: 'Active',
        }),
        makeAdminUserRaw({
          user_id: 3,
          name: null,
          email: null,
          role: null,
          email_verified: null,
          created_at: null,
        }),
        makeAdminUserRaw({
          user_id: 7,
          name: 'Legacy Role Account',
          email: 'legacy@example.com',
          role: 'coordinator',
          email_verified: true,
        }),
      ],
    });
    assert.equal(res.status, 'ok');
    assert.deepEqual(
      res.data.map((u) => u.user_id),
      [3, 7, 12]
    );
    assert.equal(res.data[0].role_category, 'other');
    assert.equal(res.data[0].role_label, 'Role unavailable');
    assert.equal(res.data[0].email_verified, null);
    assert.equal(res.data[1].role_category, 'other');
    assert.equal(res.data[1].role_label, 'Unrecognized (coordinator)');
    assert.equal(res.data[2].role_category, 'recruiter');
    assert.equal(res.data[2].email_verified, false);
    assert.equal('status' in res.data[2], false);
    assert.equal('password' in res.data[2], false);
    assert.equal('password_hash' in res.data[2], false);
    assert.equal('refresh_token' in res.data[2], false);
    assert.equal('verification_token' in res.data[2], false);
    assert.equal('reset_token' in res.data[2], false);
    assert.equal('resume_path' in res.data[2], false);
    assert.equal('behavioral_score' in res.data[2], false);
  });

  it('handles empty directory honestly and rejects malformed envelopes, invalid/duplicate IDs, and bad verification types', () => {
    const empty = parseAdminUsersResponse({ success: true, data: [] });
    assert.equal(empty.status, 'ok');
    assert.deepEqual(empty.data, []);

    assert.equal(parseAdminUsersResponse(null).status, 'invalid');
    assert.equal(parseAdminUsersResponse({ success: false, data: [] }).status, 'invalid');
    assert.equal(parseAdminUsersResponse({ success: true, data: {} }).status, 'invalid');
    for (const badId of [0, -1, 1.5, '1', null]) {
      assert.equal(
        parseAdminUsersResponse({ success: true, data: [makeAdminUserRaw({ user_id: badId })] }).status,
        'invalid'
      );
    }
    assert.equal(
      parseAdminUsersResponse({
        success: true,
        data: [makeAdminUserRaw({ user_id: 5 }), makeAdminUserRaw({ user_id: 5 })],
      }).status,
      'invalid'
    );
    // Must never coerce strings or numbers into booleans for email_verified
    for (const badVerified of ['true', 'false', 1, 0, {}]) {
      assert.equal(
        parseAdminUsersResponse({
          success: true,
          data: [makeAdminUserRaw({ email_verified: badVerified })],
        }).status,
        'invalid'
      );
    }
    assert.equal(
      parseAdminUsersResponse({ success: true, data: [makeAdminUserRaw({ name: 42 })] }).status,
      'invalid'
    );
  });

  it('formats naive and offset timestamps honestly and rejects invalid dates', () => {
    assert.equal(formatAccountCreatedAt(null), 'Unavailable');
    assert.equal(formatAccountCreatedAt(''), 'Unavailable');
    assert.equal(formatAccountCreatedAt('not-a-timestamp'), 'Unavailable');
    assert.equal(formatAccountCreatedAt('2026-02-30T10:00:00'), 'Unavailable');
    const naive = formatAccountCreatedAt('2026-12-01T09:15:00');
    assert.notEqual(naive, 'Unavailable');
    assert.ok(!/UTC|GMT|Z\b/i.test(naive));
    const withTz = formatAccountCreatedAt('2026-12-01T09:15:00Z');
    assert.notEqual(withTz, 'Unavailable');
    assert.equal(formatEmailVerificationLabel(true), 'Email verified');
    assert.equal(formatEmailVerificationLabel(false), 'Email not verified');
    assert.equal(formatEmailVerificationLabel(null), 'Verification status unavailable');
    assert.deepEqual(classifyAdminUserRole('applicant'), {
      category: 'applicant',
      label: 'Applicant',
    });
    assert.deepEqual(classifyAdminUserRole('superadmin'), {
      category: 'superadmin',
      label: 'Superadmin',
    });
  });

  it('computes honest directory summaries and applies search, role, and verification filters', () => {
    const parsed = parseAdminUsersResponse({
      success: true,
      data: [
        makeAdminUserRaw({ user_id: 1, name: 'Alice One', email: 'alice@example.com', role: 'applicant', email_verified: true }),
        makeAdminUserRaw({ user_id: 2, name: 'Bob Two', email: 'bob@example.com', role: 'recruiter', email_verified: false }),
        makeAdminUserRaw({ user_id: 3, name: 'Cara Legacy', email: 'cara@example.com', role: 'legacy_role', email_verified: null }),
      ],
    });
    assert.equal(parsed.status, 'ok');
    const summary = computeAdminUserDirectorySummary(parsed.data);
    assert.equal(summary.returned_total, 3);
    assert.equal(summary.applicants, 1);
    assert.equal(summary.recruiters, 1);
    assert.equal(summary.other_roles, 1);
    assert.equal(summary.email_verified, 1);
    assert.equal(summary.email_unverified, 1);
    assert.equal(summary.email_verification_unavailable, 1);

    assert.deepEqual(getAvailableUserRoleFilters(parsed.data), ['applicant', 'recruiter', 'other']);
    assert.equal(filterAdminUsers(parsed.data, 'ALICE', 'all', 'all').length, 1);
    assert.equal(filterAdminUsers(parsed.data, 'bob@example', 'all', 'all').length, 1);
    assert.equal(filterAdminUsers(parsed.data, '3', 'all', 'all').length, 1);
    assert.equal(filterAdminUsers(parsed.data, '', 'recruiter', 'all').length, 1);
    assert.equal(filterAdminUsers(parsed.data, '', 'all', 'verified').length, 1);
    assert.equal(filterAdminUsers(parsed.data, '', 'all', 'unverified').length, 1);
    assert.equal(filterAdminUsers(parsed.data, '', 'all', 'unavailable').length, 1);
    assert.equal(filterAdminUsers(parsed.data, 'alice', 'recruiter', 'all').length, 0);
  });

  it('fetchAdminUsers throws AdminResponseError on malformed response instead of returning mock rows', async () => {
    const originalGet = api.get;
    api.get = async () => ({ data: { success: false, data: [] } });
    try {
      await assert.rejects(
        () => fetchAdminUsers(),
        (err) => err instanceof AdminResponseError && err.kind === 'invalid'
      );
    } finally {
      api.get = originalGet;
    }
  });
});

describe('index.css theme token WCAG contrast calculations', () => {
  function hslToRgb(h, s, l) {
    const sat = s / 100;
    const lig = l / 100;
    const c = (1 - Math.abs(2 * lig - 1)) * sat;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = lig - c / 2;
    let [r, g, b] = [0, 0, 0];
    if (h < 60) [r, g, b] = [c, x, 0];
    else if (h < 120) [r, g, b] = [x, c, 0];
    else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c];
    else if (h < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [r + m, g + m, b + m];
  }

  function luminance([r, g, b]) {
    const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function contrastRatio(c1, c2) {
    const l1 = luminance(hslToRgb(...c1));
    const l2 = luminance(hslToRgb(...c2));
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function parseBlockTokens(cssBlock) {
    const tokens = {};
    const re = /--([a-z-]+):\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*;/g;
    let m;
    while ((m = re.exec(cssBlock)) !== null) {
      tokens[m[1]] = [Number(m[2]), Number(m[3]), Number(m[4])];
    }
    return tokens;
  }

  it('maintains >= 4.5:1 normal-text token contrast for light and dark critical pairs', () => {
    const css = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/index.css'), 'utf8');
    const lightBlock = css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? '';
    const darkBlock = css.match(/\.dark\s*\{([^}]+)\}/)?.[1] ?? '';
    const light = parseBlockTokens(lightBlock);
    const dark = parseBlockTokens(darkBlock);

    for (const [label, fg, bg] of [
      ['light text-main/bg', light['text-main'], light.bg],
      ['light text-main/surface', light['text-main'], light.surface],
      ['light text-muted/surface', light['text-muted'], light.surface],
      ['light text-muted/surface-subtle', light['text-muted'], light['surface-subtle']],
      ['light primary-fg/primary', light['primary-fg'], light.primary],
      ['light primary-fg/primary-hover', light['primary-fg'], light['primary-hover']],
      ['light warning/surface', light.warning, light.surface],
      ['light warning/bg', light.warning, light.bg],
      ['light warning/surface-subtle', light.warning, light['surface-subtle']],
      ['light success/surface', light.success, light.surface],
      ['light danger/surface', light.danger, light.surface],
      ['dark text-main/bg', dark['text-main'], dark.bg],
      ['dark text-main/surface', dark['text-main'], dark.surface],
      ['dark text-muted/surface', dark['text-muted'], dark.surface],
      ['dark primary-fg/primary', dark['primary-fg'], dark.primary],
      ['dark primary-fg/primary-hover', dark['primary-fg'], dark['primary-hover']],
      ['dark primary/surface', dark.primary, dark.surface],
      ['dark primary-hover/surface', dark['primary-hover'], dark.surface],
      ['dark success/surface', dark.success, dark.surface],
      ['dark warning/surface', dark.warning, dark.surface],
      ['dark danger/surface', dark.danger, dark.surface],
    ]) {
      assert.ok(fg && bg, `missing token for ${label}`);
      const r = contrastRatio(fg, bg);
      assert.ok(r >= 4.5, `${label} contrast ${r.toFixed(2)}:1 is below 4.5:1`);
    }
  });
});

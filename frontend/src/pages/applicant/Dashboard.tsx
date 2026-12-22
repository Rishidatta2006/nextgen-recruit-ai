import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AlertCircle, Calendar, RefreshCw } from 'lucide-react';
import {
  getFirstName,
  useApplicantData,
} from '../../context/applicantDataContextValue';
import { useAuth } from '../../context/authContextValue';
import {
  fetchApplicantApplications,
  fetchApplicantDashboard,
  fetchApplicantInterviewsWithMeta,
  fetchApplicantProfile,
  fetchApprovedJobs,
} from '../../services/applicantService';
import { normalizeApiError } from '../../services/apiErrors';
import { calculateRealProfileCompletion } from '../../utils/profileCompletion';
import {
  classifyInterviewRecord,
  formatNaiveDateTime,
  isNaiveDateTimeInPast,
  type ApplicantApplicationRecord,
  type ApplicantDashboardData,
  type ApplicantInterviewRecord,
  type ApplicantProfileRecord,
  type ApprovedJobRecord,
} from '../../types/applicant';
import {
  formatCalendarDate,
  formatTimeRange,
  getRelativeDayLabel,
  getRelativePastLabel,
} from '../../lib/dateFormat';
import { resolvePortalPath } from '../../lib/portalPath';
import {
  ApplicationStatusBadge,
  PreviewNotice,
  StatusLabel,
} from '../../components/applicant/StatusBadge';

/**
 * Authenticated production Applicant Dashboard backed solely by FastAPI responses.
 * Never displays synthetic preview fixtures or turns failed API calls into zeros.
 */
export function LiveApplicantDashboard() {
  const { user } = useAuth();

  const [dashboard, setDashboard] = useState<ApplicantDashboardData | null>(null);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ApplicantProfileRecord | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [applications, setApplications] = useState<ApplicantApplicationRecord[] | null>(null);
  const [appsError, setAppsError] = useState<string | null>(null);
  const [interviews, setInterviews] = useState<ApplicantInterviewRecord[] | null>(null);
  const [interviewTimezone, setInterviewTimezone] = useState<string | null>(null);
  const [interviewsError, setInterviewsError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<ApprovedJobRecord[] | null>(null);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    const reqId = (requestIdRef.current += 1);
    setLoading(true);
    setDashboardError(null);
    setProfileError(null);
    setAppsError(null);
    setInterviewsError(null);
    setJobsError(null);

    const [dashRes, profRes, appsRes, ivRes, jobsRes] = await Promise.allSettled([
      fetchApplicantDashboard(signal),
      fetchApplicantProfile(signal),
      fetchApplicantApplications(signal),
      fetchApplicantInterviewsWithMeta(signal),
      fetchApprovedJobs(signal),
    ]);

    if (signal?.aborted || requestIdRef.current !== reqId) return;

    if (dashRes.status === 'fulfilled') {
      setDashboard(dashRes.value);
    } else {
      setDashboard(null);
      setDashboardError(normalizeApiError(dashRes.reason).message);
    }

    if (profRes.status === 'fulfilled') {
      setProfile(profRes.value);
    } else {
      setProfile(null);
      setProfileError(normalizeApiError(profRes.reason).message);
    }

    if (appsRes.status === 'fulfilled') {
      setApplications(appsRes.value);
    } else {
      setApplications(null);
      setAppsError(normalizeApiError(appsRes.reason).message);
    }

    if (ivRes.status === 'fulfilled') {
      setInterviews(ivRes.value.interviews);
      setInterviewTimezone(ivRes.value.interviewTimezone);
    } else {
      setInterviews(null);
      setInterviewTimezone(null);
      setInterviewsError(normalizeApiError(ivRes.reason).message);
    }

    if (jobsRes.status === 'fulfilled') {
      setJobs(jobsRes.value);
    } else {
      setJobs(null);
      setJobsError(normalizeApiError(jobsRes.reason).message);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      setDashboard(null);
      setProfile(null);
      setApplications(null);
      setInterviews(null);
      setJobs(null);
      void loadAll(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [loadAll, user?.user_id]);

  const profileCompletion = useMemo(
    () => calculateRealProfileCompletion(user, profile),
    [user, profile]
  );

  const recentApplications = useMemo(() => {
    if (!applications) return [];
    return [...applications]
      .sort((a, b) => (b.applied_at ?? '').localeCompare(a.applied_at ?? ''))
      .slice(0, 4);
  }, [applications]);

  const nextInterview = useMemo(() => {
    if (!interviews) return null;
    const activeAppIds = applications
      ? new Set(applications.filter((a) => a.interview_scheduled).map((a) => a.application_id))
      : undefined;
    const active = interviews
      .filter((item) => classifyInterviewRecord(item, activeAppIds) === 'active')
      .filter((item) => !isNaiveDateTimeInPast(item.scheduled_time))
      .sort((a, b) => a.scheduled_time.localeCompare(b.scheduled_time));
    return active[0] ?? null;
  }, [interviews, applications]);

  const recentOpenings = useMemo(() => {
    if (!jobs) return [];
    return [...jobs]
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
      .slice(0, 3);
  }, [jobs]);

  const appliedJobIds = useMemo(
    () => new Set((applications ?? []).map((a) => a.job_id)),
    [applications]
  );

  const firstName = getFirstName(user?.name || 'Applicant');

  const kpiCards = [
    {
      label: 'Applications submitted',
      value: dashboard ? String(dashboard.applications_submitted) : dashboardError ? 'Unavailable' : '—',
    },
    {
      label: 'Shortlisted',
      value: dashboard ? String(dashboard.shortlisted) : dashboardError ? 'Unavailable' : '—',
    },
    {
      label: 'Scheduled interviews',
      value: dashboard ? String(dashboard.interviews_scheduled) : dashboardError ? 'Unavailable' : '—',
    },
    {
      label: 'Open approved jobs',
      value: dashboard ? String(dashboard.available_jobs) : dashboardError ? 'Unavailable' : '—',
    },
  ];

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-text-muted">
            Review your applications, scheduled interviews, and currently open approved roles.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 lg:shrink-0">
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <Link
            to="/applicant/applications"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            View applications
          </Link>
          <Link
            to="/applicant/jobs"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Browse jobs
          </Link>
        </div>
      </div>

      {dashboardError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border border-danger/25 bg-danger/10 text-sm text-danger"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Unable to load summary counts: {dashboardError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="text-xs font-semibold underline cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <section aria-label="Application summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((metric) => (
          <div
            key={metric.label}
            className="bg-surface/95 border border-border rounded-xl p-5 space-y-1.5"
          >
            <div className="text-xs font-medium text-text-muted">{metric.label}</div>
            <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
              {metric.value}
            </div>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-text-main">Recent applications</h2>
            <Link
              to="/applicant/applications"
              className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
            >
              View all
            </Link>
          </div>
          {loading && !applications && !appsError ? (
            <div className="p-8 text-center text-sm text-text-muted">Loading applications...</div>
          ) : appsError ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-medium text-danger">Unable to load applications</p>
              <p className="text-xs text-text-muted">{appsError}</p>
            </div>
          ) : recentApplications.length === 0 ? (
            <div className="p-8 text-center space-y-2 flex-1 flex flex-col justify-center">
              <p className="text-sm font-medium text-text-main">No applications yet</p>
              <p className="text-xs text-text-muted">
                Browse open positions to submit your first application.
              </p>
            </div>
          ) : (
            <>
              {/* Compact stacked layout on narrow mobile widths (no clipped columns) */}
              <div className="sm:hidden divide-y divide-border">
                {recentApplications.map((app) => (
                  <div key={app.application_id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={`/applicant/applications?selected=${app.application_id}`}
                          className="text-sm font-medium text-text-main hover:text-primary transition-colors block break-words"
                        >
                          {app.job_title}
                        </Link>
                        <div className="text-xs text-text-muted mt-0.5 break-words">
                          {app.company}
                        </div>
                      </div>
                      <div className="shrink-0">
                        <ApplicationStatusBadge status={app.status} />
                      </div>
                    </div>
                    <div className="text-xs text-text-muted font-mono tabular-nums">
                      Applied {formatNaiveDateTime(app.applied_at)}
                    </div>
                  </div>
                ))}
              </div>
              {/* Preserved desktop/tablet table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                      <th scope="col" className="py-3 px-5">
                        Role
                      </th>
                      <th scope="col" className="py-3 px-5">
                        Status
                      </th>
                      <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">
                        Applied
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {recentApplications.map((app) => (
                      <tr
                        key={app.application_id}
                        className="hover:bg-surface-hover/40 transition-colors"
                      >
                        <td className="py-3.5 px-5">
                          <Link
                            to={`/applicant/applications?selected=${app.application_id}`}
                            className="font-medium text-text-main hover:text-primary transition-colors block"
                          >
                            {app.job_title}
                          </Link>
                          <div className="text-xs text-text-muted mt-0.5">{app.company}</div>
                        </td>
                        <td className="py-3.5 px-5">
                          <ApplicationStatusBadge status={app.status} />
                        </td>
                        <td className="py-3.5 px-5 text-right text-xs text-text-muted whitespace-nowrap font-mono tabular-nums">
                          {formatNaiveDateTime(app.applied_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <div className="lg:col-span-4 space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-text-main">Upcoming interview</h2>
            {loading && !interviews && !interviewsError ? (
              <p className="text-xs text-text-muted">Loading interviews...</p>
            ) : interviewsError ? (
              <p className="text-xs text-danger">Unable to load interviews: {interviewsError}</p>
            ) : nextInterview ? (
              <>
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold text-text-main">
                    {nextInterview.job_title}
                  </div>
                  <div className="text-xs text-text-muted">{nextInterview.company_name}</div>
                  <div className="pt-1 text-xs text-text-muted space-y-1">
                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                      <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{formatNaiveDateTime(nextInterview.scheduled_time)}</span>
                    </div>
                    <p className="text-[11px] text-text-muted">
                      {interviewTimezone
                        ? `Server database timezone: ${interviewTimezone}.`
                        : 'Timezone not specified by server.'}
                    </p>
                  </div>
                </div>
                <Link
                  to="/applicant/interviews"
                  className="w-full inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors"
                >
                  Open interviews
                </Link>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-text-muted leading-relaxed">
                  No upcoming active interviews are scheduled right now.
                </p>
                <Link
                  to="/applicant/interviews"
                  className="inline-block text-xs font-medium text-primary hover:underline"
                >
                  View interview records
                </Link>
              </div>
            )}
          </section>

          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <h2 className="font-semibold text-text-main">Profile completeness</h2>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {profileError ? 'Unavailable' : `${profileCompletion.percent}%`}
              </span>
            </div>
            {profileError ? (
              <p className="text-xs text-danger">Unable to load profile: {profileError}</p>
            ) : (
              <>
                <div
                  className="h-2 rounded-full bg-surface-subtle overflow-hidden"
                  role="progressbar"
                  aria-valuenow={profileCompletion.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Profile completeness"
                >
                  <div
                    className="h-full bg-primary rounded-full transition-[width] duration-300"
                    style={{ width: `${profileCompletion.percent}%` }}
                  />
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  {profileCompletion.missingFields.length === 0
                    ? `${profileCompletion.completedCount} of ${profileCompletion.totalCount} required saved fields completed.`
                    : `Missing saved fields: ${profileCompletion.missingFields.join(', ')}.`}
                </p>
                <p className="text-[11px] text-text-muted">
                  Certifications are optional and excluded from this percentage. Resume upload is
                  optional when applying.
                </p>
              </>
            )}
            <Link
              to="/applicant/profile"
              className="inline-block text-xs font-medium text-primary hover:underline"
            >
              {profile ? 'Update profile' : 'Complete profile'}
            </Link>
          </section>
        </div>
      </div>

      {/* Status distribution & available scores (genuine backend data only) */}
      {dashboard && (dashboard.application_status_chart.length > 0 || dashboard.exam_scores_chart.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-text-main">Application status summary</h2>
            {dashboard.application_status_chart.length === 0 ? (
              <p className="text-xs text-text-muted">No recorded status breakdown yet.</p>
            ) : (
              <div className="divide-y divide-border text-sm">
                {dashboard.application_status_chart.map((entry) => (
                  <div key={entry.status} className="py-2.5 flex items-center justify-between gap-4">
                    <ApplicationStatusBadge status={entry.status} />
                    <span className="font-mono text-text-main tabular-nums">{entry.count}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
            <h2 className="text-base font-semibold text-text-main">Recorded assessment scores</h2>
            {dashboard.exam_scores_chart.length === 0 ? (
              <p className="text-xs text-text-muted">No completed assessment scores recorded yet.</p>
            ) : (
              <div className="flex flex-wrap gap-3">
                {dashboard.exam_scores_chart.map((score, idx) => (
                  <div
                    key={`${idx}-${score}`}
                    className="px-3.5 py-2 rounded-lg border border-border bg-surface-subtle/60"
                  >
                    <div className="text-[11px] text-text-muted">Assessment {idx + 1}</div>
                    <div className="text-sm font-bold font-mono text-text-main tabular-nums">
                      {Math.round(score)}%
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <section className="bg-surface/95 border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-text-main">Recently posted openings</h2>
          <Link to="/applicant/jobs" className="text-xs font-medium text-primary hover:underline">
            Explore all jobs
          </Link>
        </div>
        {loading && !jobs && !jobsError ? (
          <div className="p-8 text-center text-sm text-text-muted">Loading jobs...</div>
        ) : jobsError ? (
          <div className="p-8 text-center text-sm text-danger">Unable to load jobs: {jobsError}</div>
        ) : recentOpenings.length === 0 ? (
          <div className="p-8 text-center text-sm text-text-muted">
            No open approved positions are available right now.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {recentOpenings.map((job) => {
              const isApplied = appliedJobIds.has(job.job_id);
              return (
                <div
                  key={job.job_id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-hover/40 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="text-sm font-semibold text-text-main">{job.title}</span>
                      {isApplied && <StatusLabel status="Applied" />}
                    </div>
                    <div className="text-xs text-text-muted">
                      {job.company}
                      {job.location ? ` — ${job.location}` : ''}
                      {job.job_type ? `, ${job.job_type}` : ''}
                      {job.salary ? `, ${job.salary}` : ', Salary not disclosed'}
                    </div>
                  </div>
                  <Link
                    to={`/applicant/jobs?query=${encodeURIComponent(job.title)}`}
                    className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors w-fit shrink-0 whitespace-nowrap"
                  >
                    View role
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * Development-only preview Dashboard using synthetic ApplicantDataContext.
 * All internal CTA hrefs stay inside `/__preview/applicant/*` via resolvePortalPath.
 */
export default function Dashboard() {
  const location = useLocation();
  const {
    profile,
    profileCompletion,
    jobs,
    applications,
    savedJobIds,
    appliedJobIds,
    scheduledInterviews,
  } = useApplicantData();

  const p = (target: string) => resolvePortalPath(location.pathname, target);

  const metrics = useMemo(() => {
    const activeCount = applications.filter(
      (app) => app.status !== 'Rejected' && app.status !== 'Withdrawn'
    ).length;
    const shortlistedCount = applications.filter(
      (app) => app.status === 'Shortlisted'
    ).length;
    const upcomingInterviewCount = scheduledInterviews.filter(
      (item) => item.status === 'upcoming' || item.status === 'available'
    ).length;

    return [
      { label: 'Active applications', value: activeCount },
      { label: 'Shortlisted', value: shortlistedCount },
      { label: 'Scheduled interviews', value: upcomingInterviewCount },
      { label: 'Saved jobs', value: savedJobIds.length },
    ];
  }, [applications, savedJobIds.length, scheduledInterviews]);

  const recentApplications = useMemo(
    () =>
      [...applications]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 4),
    [applications]
  );

  const nextInterview = useMemo(() => {
    const upcoming = scheduledInterviews
      .filter((item) => item.status === 'upcoming' || item.status === 'available')
      .sort(
        (a, b) =>
          new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime()
      );
    return upcoming[0] ?? null;
  }, [scheduledInterviews]);

  const recentOpenings = useMemo(
    () =>
      [...jobs]
        .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime())
        .slice(0, 3),
    [jobs]
  );

  const firstName = getFirstName(profile.name);

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-text-muted">
            Review your active applications, scheduled interviews, and recently posted openings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 lg:shrink-0">
          <Link
            to={p('/applicant/applications')}
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            View applications
          </Link>
          <Link
            to={p('/applicant/jobs')}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Browse jobs
          </Link>
        </div>
      </div>

      <PreviewNotice />

      <section aria-label="Application summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="bg-surface/95 border border-border rounded-xl p-5 space-y-1.5"
          >
            <div className="text-xs font-medium text-text-muted">{metric.label}</div>
            <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
              {metric.value}
            </div>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-text-main">Recent applications</h2>
            <Link
              to={p('/applicant/applications')}
              className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
            >
              View all
            </Link>
          </div>
          {recentApplications.length === 0 ? (
            <div className="p-8 text-center space-y-2 flex-1 flex flex-col justify-center">
              <p className="text-sm font-medium text-text-main">No applications yet</p>
              <p className="text-xs text-text-muted">
                Browse open positions to submit your first application.
              </p>
            </div>
          ) : (
            <>
              {/* Compact stacked layout on narrow mobile widths (no clipped columns) */}
              <div className="sm:hidden divide-y divide-border">
                {recentApplications.map((app) => (
                  <div key={app.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={p(`/applicant/applications?selected=${encodeURIComponent(app.id)}`)}
                          className="text-sm font-medium text-text-main hover:text-primary transition-colors block break-words"
                        >
                          {app.role}
                        </Link>
                        <div className="text-xs text-text-muted mt-0.5 break-words">
                          {app.company}
                        </div>
                      </div>
                      <div className="shrink-0">
                        <ApplicationStatusBadge status={app.status} />
                      </div>
                    </div>
                    <div className="text-xs text-text-muted">
                      Updated{' '}
                      <time dateTime={app.updatedAt} title={formatCalendarDate(app.updatedAt)}>
                        {getRelativePastLabel(app.updatedAt)}
                      </time>
                    </div>
                  </div>
                ))}
              </div>
              {/* Preserved desktop/tablet table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                      <th scope="col" className="py-3 px-5">
                        Role
                      </th>
                      <th scope="col" className="py-3 px-5 hidden md:table-cell">
                        Location
                      </th>
                      <th scope="col" className="py-3 px-5">
                        Status
                      </th>
                      <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">
                        Updated
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {recentApplications.map((app) => (
                      <tr key={app.id} className="hover:bg-surface-hover/40 transition-colors">
                        <td className="py-3.5 px-5">
                          <Link
                            to={p(`/applicant/applications?selected=${encodeURIComponent(app.id)}`)}
                            className="font-medium text-text-main hover:text-primary transition-colors block"
                          >
                            {app.role}
                          </Link>
                          <div className="text-xs text-text-muted mt-0.5">{app.company}</div>
                        </td>
                        <td className="py-3.5 px-5 text-text-muted hidden md:table-cell">
                          {app.location}
                        </td>
                        <td className="py-3.5 px-5">
                          <ApplicationStatusBadge status={app.status} />
                        </td>
                        <td className="py-3.5 px-5 text-right text-xs text-text-muted whitespace-nowrap">
                          <time dateTime={app.updatedAt} title={formatCalendarDate(app.updatedAt)}>
                            {getRelativePastLabel(app.updatedAt)}
                          </time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <div className="lg:col-span-4 space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-text-main">Upcoming interview</h2>
            {nextInterview ? (
              <>
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold text-text-main">{nextInterview.role}</div>
                  <div className="text-xs text-text-muted">
                    {nextInterview.company} — {nextInterview.format}
                  </div>
                  <div className="pt-1.5 space-y-1 text-xs text-text-muted">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {getRelativeDayLabel(nextInterview.scheduledStart)} (
                        {formatCalendarDate(nextInterview.scheduledStart, nextInterview.timeZone)})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                      <span>
                        {formatTimeRange(
                          nextInterview.scheduledStart,
                          nextInterview.durationMinutes,
                          nextInterview.timeZone
                        )}{' '}
                        ({nextInterview.durationMinutes} min)
                      </span>
                    </div>
                  </div>
                </div>
                <Link
                  to={p('/applicant/interviews')}
                  className="w-full inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors"
                >
                  Open interviews
                </Link>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-text-muted leading-relaxed">
                  No upcoming interviews are currently scheduled.
                </p>
                <Link
                  to={p('/applicant/interviews')}
                  className="inline-block text-xs font-medium text-primary hover:underline"
                >
                  View interview history
                </Link>
              </div>
            )}
          </section>

          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <h2 className="font-semibold text-text-main">Profile completeness</h2>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {profileCompletion.percent}%
              </span>
            </div>
            <div
              className="h-2 rounded-full bg-surface-subtle overflow-hidden"
              role="progressbar"
              aria-valuenow={profileCompletion.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Profile completeness"
            >
              <div
                className="h-full bg-primary rounded-full transition-[width] duration-300"
                style={{ width: `${profileCompletion.percent}%` }}
              />
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              {profileCompletion.missingFields.length === 0
                ? `${profileCompletion.completedCount} of ${profileCompletion.totalCount} profile fields completed.`
                : `Missing: ${profileCompletion.missingFields.join(', ')}.`}
            </p>
            <Link
              to={p('/applicant/profile')}
              className="inline-block text-xs font-medium text-primary hover:underline"
            >
              {profileCompletion.missingFields.length === 0 ? 'Review profile' : 'Update profile'}
            </Link>
          </section>
        </div>
      </div>

      <section className="bg-surface/95 border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-text-main">Recently posted openings</h2>
          <Link to={p('/applicant/jobs')} className="text-xs font-medium text-primary hover:underline">
            Explore all jobs
          </Link>
        </div>
        {recentOpenings.length === 0 ? (
          <div className="p-8 text-center text-sm text-text-muted">
            No open positions are available right now.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {recentOpenings.map((job) => {
              const isApplied = appliedJobIds.includes(job.id);
              const isSaved = savedJobIds.includes(job.id);
              return (
                <div
                  key={job.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-hover/40 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="text-sm font-semibold text-text-main">{job.title}</span>
                      {isApplied && <StatusLabel status="Applied" />}
                      {!isApplied && isSaved && <StatusLabel status="Saved" />}
                    </div>
                    <div className="text-xs text-text-muted">
                      {job.company} — {job.location} ({job.arrangement}), {job.employmentType},{' '}
                      {job.salaryLabel}
                    </div>
                  </div>
                  <Link
                    to={p(`/applicant/jobs?query=${encodeURIComponent(job.title)}`)}
                    className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors w-fit shrink-0 whitespace-nowrap"
                  >
                    View role
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

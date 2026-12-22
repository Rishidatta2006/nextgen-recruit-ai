import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Building, RefreshCw } from 'lucide-react';
import { PIPELINE_STAGES, type PipelineStage, useRecruiterData } from '../../context/recruiterDataContextValue';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';
import {
  RECRUITER_JOB_STATUS_ORDER,
  RECRUITER_STAGE_ORDER,
  formatJobDateOnly,
  type RecruiterDashboardData,
  type RecruiterJobStatusLabel,
  type RecruiterJobSummaryRecord,
  type RecruiterStageLabel,
} from '../../types/recruiter';
import {
  fetchRecruiterDashboard,
  fetchRecruiterJobs,
  formatRecruiterApiError,
  isRequestAborted,
} from '../../services/recruiterService';

const STAGE_BAR_COLORS: Record<PipelineStage, string> = {
  Applied: 'bg-text-muted/60',
  'ATS Passed': 'bg-primary/65',
  Shortlisted: 'bg-primary',
  'Interview Scheduled': 'bg-warning',
  Offer: 'bg-success/80',
  Hired: 'bg-success',
  Rejected: 'bg-danger/75',
};

const LIVE_STAGE_BAR_COLORS: Record<RecruiterStageLabel, string> = {
  Pending: 'bg-text-muted/60',
  'ATS Passed': 'bg-primary/65',
  Shortlisted: 'bg-primary',
  Selected: 'bg-success',
  Rejected: 'bg-danger/75',
};

const LIVE_JOB_STATUS_BAR_COLORS: Record<RecruiterJobStatusLabel, string> = {
  'Pending Approval': 'bg-warning',
  Approved: 'bg-success',
  Rejected: 'bg-danger/75',
  Closed: 'bg-text-muted/60',
};

export function LiveRecruiterDashboard() {
  const [dashboard, setDashboard] = useState<RecruiterDashboardData | null>(null);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState<string | null>(null);

  const [jobs, setJobs] = useState<RecruiterJobSummaryRecord[] | null>(null);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);

  const dashAbortRef = useRef<AbortController | null>(null);
  const jobsAbortRef = useRef<AbortController | null>(null);
  const dashReqIdRef = useRef(0);
  const jobsReqIdRef = useRef(0);

  const loadDashboard = useCallback(async () => {
    dashAbortRef.current?.abort();
    const controller = new AbortController();
    dashAbortRef.current = controller;
    const reqId = ++dashReqIdRef.current;

    setDashLoading(true);
    setDashError(null);
    try {
      const data = await fetchRecruiterDashboard(controller.signal);
      if (dashReqIdRef.current !== reqId) return;
      setDashboard(data);
    } catch (err) {
      if (isRequestAborted(err) || dashReqIdRef.current !== reqId) return;
      setDashError(formatRecruiterApiError(err, 'dashboard').message);
    } finally {
      if (dashReqIdRef.current === reqId) {
        setDashLoading(false);
      }
    }
  }, []);

  const loadJobs = useCallback(async () => {
    jobsAbortRef.current?.abort();
    const controller = new AbortController();
    jobsAbortRef.current = controller;
    const reqId = ++jobsReqIdRef.current;

    setJobsLoading(true);
    setJobsError(null);
    try {
      const data = await fetchRecruiterJobs(controller.signal);
      if (jobsReqIdRef.current !== reqId) return;
      setJobs(data);
    } catch (err) {
      if (isRequestAborted(err) || jobsReqIdRef.current !== reqId) return;
      setJobsError(formatRecruiterApiError(err, 'jobs_load').message);
    } finally {
      if (jobsReqIdRef.current === reqId) {
        setJobsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const dashController = new AbortController();
    dashAbortRef.current = dashController;
    const dashReqId = ++dashReqIdRef.current;

    fetchRecruiterDashboard(dashController.signal)
      .then((data) => {
        if (dashReqIdRef.current === dashReqId) {
          setDashboard(data);
        }
      })
      .catch((err) => {
        if (!isRequestAborted(err) && dashReqIdRef.current === dashReqId) {
          setDashError(formatRecruiterApiError(err, 'dashboard').message);
        }
      })
      .finally(() => {
        if (dashReqIdRef.current === dashReqId) {
          setDashLoading(false);
        }
      });

    const jobsController = new AbortController();
    jobsAbortRef.current = jobsController;
    const jobsReqId = ++jobsReqIdRef.current;

    fetchRecruiterJobs(jobsController.signal)
      .then((data) => {
        if (jobsReqIdRef.current === jobsReqId) {
          setJobs(data);
        }
      })
      .catch((err) => {
        if (!isRequestAborted(err) && jobsReqIdRef.current === jobsReqId) {
          setJobsError(formatRecruiterApiError(err, 'jobs_load').message);
        }
      })
      .finally(() => {
        if (jobsReqIdRef.current === jobsReqId) {
          setJobsLoading(false);
        }
      });

    return () => {
      dashController.abort();
      jobsController.abort();
    };
  }, []);

  const recentJobs = useMemo(() => (jobs ? jobs.slice(0, 5) : []), [jobs]);

  const kpis = dashboard
    ? [
        {
          label: 'Total jobs posted',
          value: dashboard.total_jobs_posted,
          subtext: `${dashboard.job_status_counts.Approved} approved`,
        },
        {
          label: 'Total applications',
          value: dashboard.total_applicants,
          subtext: 'Submitted applications',
        },
        {
          label: 'Shortlisted candidates',
          value: dashboard.shortlisted_candidates,
          subtext: 'Milestone count*',
        },
        {
          label: 'Scheduled interviews',
          value: dashboard.interviews_scheduled,
          subtext: 'Active & undecided*',
        },
        {
          label: 'Selected candidates',
          value: dashboard.selected_candidates,
          subtext: 'Recorded selection*',
        },
      ]
    : [];

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Recruiter overview
          </h1>
          <p className="text-sm text-text-muted">
            {dashboard
              ? `Signed in as ${dashboard.recruiter_name}. Showing live database counts for your account.`
              : 'Live recruitment summary for your account.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link
            to="/recruiter/profile"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Company profile
          </Link>
          <button
            type="button"
            onClick={() => {
              void loadDashboard();
              void loadJobs();
            }}
            disabled={dashLoading && jobsLoading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${dashLoading || jobsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* No-profile setup notice (HTTP 200, has_profile=false) */}
      {dashboard && !dashboard.has_profile && (
        <section
          role="status"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-border"
        >
          <div className="flex items-start gap-3 min-w-0">
            <Building className="w-5 h-5 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 min-w-0">
              <h2 className="text-sm font-semibold text-text-main">
                Company profile not created
              </h2>
              <p className="text-xs text-text-muted leading-relaxed">
                Create your company profile to submit it for administrator verification. Counts remain zero until your profile is verified and jobs are posted.
              </p>
            </div>
          </div>
          <Link
            to="/recruiter/profile"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap shrink-0 w-fit"
          >
            Set up company profile
          </Link>
        </section>
      )}

      {/* Dashboard Error */}
      {dashError && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl border border-danger/30 bg-danger/10 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{dashError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry summary
          </button>
        </section>
      )}

      {/* Loading skeleton */}
      {dashLoading && !dashboard && !dashError && (
        <section aria-label="Loading dashboard metrics" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="bg-surface/95 border border-border rounded-xl p-5 space-y-2">
              <div className="h-3 w-24 rounded bg-surface-subtle" />
              <div className="h-7 w-12 rounded bg-surface-subtle" />
              <div className="h-3 w-20 rounded bg-surface-subtle" />
            </div>
          ))}
        </section>
      )}

      {/* KPI Strip */}
      {dashboard && (
        <section aria-label="Recruiting summary metrics" className="space-y-2">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {kpis.map((item) => (
              <div
                key={item.label}
                className="bg-surface/95 border border-border rounded-xl p-5 space-y-1 min-w-0"
              >
                <div className="text-xs font-medium text-text-muted">{item.label}</div>
                <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
                  {item.value}
                </div>
                <div className="text-xs text-text-muted">{item.subtext}</div>
              </div>
            ))}
          </div>
          <p className="text-xs text-text-muted leading-relaxed">
            *Milestone counts may overlap (for example, an application can be both shortlisted and currently scheduled or selected). Do not sum those cards together. Total applications reflects submitted application records, not guaranteed unique people.
          </p>
        </section>
      )}

      {/* Mutually Exclusive Breakdowns */}
      {dashboard && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Application Stage Distribution */}
          <section className="lg:col-span-7 bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-text-main">
                Application stage distribution
              </h2>
              <p className="text-xs text-text-muted">
                Mutually exclusive snapshot totaling {dashboard.total_applicants}{' '}
                {dashboard.total_applicants === 1 ? 'application' : 'applications'}. Each application appears once in its current resolved stage.
              </p>
            </div>

            {dashboard.total_applicants === 0 ? (
              <div className="py-8 text-sm text-text-muted">
                No applications have been submitted to your job postings yet.
              </div>
            ) : (
              <>
                <ul className="space-y-3.5" aria-label="Application count by current stage">
                  {RECRUITER_STAGE_ORDER.map((stage) => {
                    const count = dashboard.stage_counts[stage];
                    const widthPct =
                      dashboard.total_applicants > 0
                        ? Math.round((count / dashboard.total_applicants) * 100)
                        : 0;
                    return (
                      <li key={stage} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-4 text-sm">
                          <span className="font-medium text-text-main">{stage}</span>
                          <span className="font-mono text-xs text-text-muted tabular-nums whitespace-nowrap">
                            {count} {count === 1 ? 'application' : 'applications'}
                          </span>
                        </div>
                        <div
                          role="img"
                          aria-label={`${stage}: ${count} ${count === 1 ? 'application' : 'applications'}`}
                          className="h-2.5 rounded-full bg-surface-subtle overflow-hidden"
                        >
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${LIVE_STAGE_BAR_COLORS[stage]}`}
                            style={{ width: count > 0 ? `${Math.max(widthPct, 2)}%` : '0%' }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="sr-only">
                  Stage summary:{' '}
                  {RECRUITER_STAGE_ORDER.map(
                    (stage) => `${stage} ${dashboard.stage_counts[stage]}`
                  ).join(', ')}
                  . Total {dashboard.total_applicants}.
                </p>
              </>
            )}
          </section>

          {/* Job Status Breakdown */}
          <section className="lg:col-span-5 bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-text-main">Job status breakdown</h2>
              <p className="text-xs text-text-muted">
                Mutually exclusive count across {dashboard.total_jobs_posted}{' '}
                {dashboard.total_jobs_posted === 1 ? 'listing' : 'listings'}.
              </p>
            </div>

            {dashboard.total_jobs_posted === 0 ? (
              <div className="py-8 text-sm text-text-muted">
                No job postings have been created for this account yet.
              </div>
            ) : (
              <>
                <ul className="space-y-3.5" aria-label="Job count by status">
                  {RECRUITER_JOB_STATUS_ORDER.map((status) => {
                    const count = dashboard.job_status_counts[status];
                    const widthPct =
                      dashboard.total_jobs_posted > 0
                        ? Math.round((count / dashboard.total_jobs_posted) * 100)
                        : 0;
                    return (
                      <li key={status} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-4 text-sm">
                          <span className="font-medium text-text-main">{status}</span>
                          <span className="font-mono text-xs text-text-muted tabular-nums whitespace-nowrap">
                            {count} {count === 1 ? 'job' : 'jobs'}
                          </span>
                        </div>
                        <div
                          role="img"
                          aria-label={`${status}: ${count} ${count === 1 ? 'job' : 'jobs'}`}
                          className="h-2.5 rounded-full bg-surface-subtle overflow-hidden"
                        >
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${LIVE_JOB_STATUS_BAR_COLORS[status]}`}
                            style={{ width: count > 0 ? `${Math.max(widthPct, 2)}%` : '0%' }}
                          />
                        </div>
                      </li>
                    );
                  })}
                  {(dashboard.job_status_counts.Unknown ?? 0) > 0 && (() => {
                    const unknownCount = dashboard.job_status_counts.Unknown ?? 0;
                    const widthPct =
                      dashboard.total_jobs_posted > 0
                        ? Math.round((unknownCount / dashboard.total_jobs_posted) * 100)
                        : 0;
                    return (
                      <li key="Unknown" className="space-y-1.5">
                        <div className="flex items-center justify-between gap-4 text-sm">
                          <span className="font-medium text-text-main">Unknown</span>
                          <span className="font-mono text-xs text-text-muted tabular-nums whitespace-nowrap">
                            {unknownCount} {unknownCount === 1 ? 'job' : 'jobs'}
                          </span>
                        </div>
                        <div
                          role="img"
                          aria-label={`Unknown: ${unknownCount} ${unknownCount === 1 ? 'job' : 'jobs'}`}
                          className="h-2.5 rounded-full bg-surface-subtle overflow-hidden"
                        >
                          <div
                            className="h-full rounded-full transition-[width] duration-300 bg-text-muted/50"
                            style={{ width: `${Math.max(widthPct, 2)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })()}
                </ul>
                <p className="sr-only">
                  Job status summary:{' '}
                  {[
                    ...RECRUITER_JOB_STATUS_ORDER.map(
                      (status) => `${status} ${dashboard.job_status_counts[status]}`
                    ),
                    ...((dashboard.job_status_counts.Unknown ?? 0) > 0
                      ? [`Unknown ${dashboard.job_status_counts.Unknown}`]
                      : []),
                  ].join(', ')}
                  . Total {dashboard.total_jobs_posted}.
                </p>
              </>
            )}
          </section>
        </div>
      )}

      {/* Recent Jobs & Navigation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-text-main">Recent job postings</h2>
            <span className="text-xs text-text-muted whitespace-nowrap">
              {jobs ? `${jobs.length} total` : jobsLoading ? 'Loading...' : 'Unavailable'}
            </span>
          </div>

          {jobsError && (
            <div role="alert" className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-danger">
              <span>{jobsError}</span>
              <button
                type="button"
                onClick={() => void loadJobs()}
                className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
              >
                Retry jobs
              </button>
            </div>
          )}

          {!jobsError && jobsLoading && !jobs && (
            <div className="px-5 py-8 text-sm text-text-muted">Loading job postings...</div>
          )}

          {!jobsError && jobs && jobs.length === 0 && (
            <div className="px-5 py-8 text-sm text-text-muted">
              No job postings found for your account yet.
            </div>
          )}

          {!jobsError && recentJobs.length > 0 && (
            <>
              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                      <th scope="col" className="py-3 px-5">Role</th>
                      <th scope="col" className="py-3 px-4">Status</th>
                      <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">Applications</th>
                      <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">Qualified</th>
                      <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-sm">
                    {recentJobs.map((job) => (
                      <tr key={job.job_id} className="hover:bg-surface-hover/40 transition-colors">
                        <td className="py-3 px-5">
                          <div className="font-medium text-text-main">{job.title}</div>
                          <div className="text-xs text-text-muted">
                            {[job.location, job.job_type].filter(Boolean).join(' · ') || 'Details not specified'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <StatusLabel status={job.status} />
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-text-main tabular-nums">
                          {job.total_applicants}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-text-main tabular-nums">
                          {job.qualified_applicants}
                        </td>
                        <td className="py-3 px-5 text-right text-xs text-text-muted whitespace-nowrap">
                          {formatJobDateOnly(job.last_date)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile stacked list */}
              <ul className="sm:hidden divide-y divide-border text-sm">
                {recentJobs.map((job) => (
                  <li key={job.job_id} className="px-5 py-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-text-main">{job.title}</div>
                        <div className="text-xs text-text-muted">
                          {[job.location, job.job_type].filter(Boolean).join(' · ') || 'Details not specified'}
                        </div>
                      </div>
                      <StatusLabel status={job.status} className="shrink-0" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                      <span className="font-mono tabular-nums text-text-main">
                        {job.total_applicants} {job.total_applicants === 1 ? 'application' : 'applications'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {job.qualified_applicants} qualified
                      </span>
                      <span>{formatJobDateOnly(job.last_date)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {/* Quick Links */}
        <section className="lg:col-span-4 bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden h-fit">
          <div className="px-5 py-4">
            <h2 className="text-base font-semibold text-text-main">Workspace</h2>
          </div>
          {[
            { label: 'Company profile', action: 'Open', to: '/recruiter/profile' },
            { label: 'Post a new job', action: 'Open', to: '/recruiter/post-job' },
            { label: 'Manage job postings', action: 'Open', to: '/recruiter/jobs' },
            { label: 'Applicants pipeline', action: 'Open', to: '/recruiter/applicants' },
            { label: 'Candidate review', action: 'Open', to: '/recruiter/candidate-performance' },
          ].map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="px-5 py-3 flex items-center justify-between gap-4 text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
            >
              <span>{link.label}</span>
              <span
                className={`text-xs font-medium whitespace-nowrap ${
                  link.action === 'Open' ? 'text-primary' : 'text-text-muted'
                }`}
              >
                {link.action}
              </span>
            </Link>
          ))}
        </section>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { jobs, candidates } = useRecruiterData();

  const summary = useMemo(() => {
    const activeJobs = jobs.filter((j) => j.status === 'Active').length;
    const pendingApprovalJobs = jobs.filter((j) => j.status === 'Pending Approval').length;
    const totalCandidates = candidates.length;
    const stageCounts = PIPELINE_STAGES.reduce<Record<PipelineStage, number>>(
      (acc, stage) => {
        acc[stage] = candidates.filter((c) => c.status === stage).length;
        return acc;
      },
      {} as Record<PipelineStage, number>
    );

    const awaitingReview = stageCounts.Applied + stageCounts['ATS Passed'];
    const shortlisted = stageCounts.Shortlisted;
    const interviews = stageCounts['Interview Scheduled'];
    const offersOrHired = stageCounts.Offer + stageCounts.Hired;
    const hired = stageCounts.Hired;
    const offerRate =
      totalCandidates > 0 ? ((offersOrHired / totalCandidates) * 100).toFixed(1) : '0.0';
    const hireRate =
      totalCandidates > 0 ? ((hired / totalCandidates) * 100).toFixed(1) : '0.0';

    return {
      totalJobs: jobs.length,
      activeJobs,
      pendingApprovalJobs,
      totalCandidates,
      stageCounts,
      awaitingReview,
      shortlisted,
      interviews,
      offersOrHired,
      hired,
      offerRate,
      hireRate,
    };
  }, [jobs, candidates]);

  const kpis = [
    {
      label: 'Active jobs',
      value: summary.activeJobs,
      subtext: `${summary.totalJobs} total listings`,
    },
    {
      label: 'Pipeline candidates',
      value: summary.totalCandidates,
      subtext: 'Current tracked records',
    },
    {
      label: 'Shortlisted',
      value: summary.shortlisted,
      subtext: 'In shortlisted stage',
    },
    {
      label: 'Interviews',
      value: summary.interviews,
      subtext: 'Scheduled stage',
    },
    {
      label: 'Hired',
      value: summary.hired,
      subtext: `${summary.stageCounts.Offer} with active offer`,
    },
  ];

  const maxStageCount = Math.max(
    1,
    ...PIPELINE_STAGES.map((stage) => summary.stageCounts[stage])
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Recruiter overview
          </h1>
          <p className="text-sm text-text-muted">
            {summary.awaitingReview} candidate{summary.awaitingReview === 1 ? '' : 's'} awaiting
            initial screening across {summary.activeJobs} active role
            {summary.activeJobs === 1 ? '' : 's'}.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/recruiter/applicants"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Review pipeline
          </Link>
          <Link
            to="/recruiter/post-job"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Post new job
          </Link>
        </div>
      </div>

      <PreviewNotice message="Demo preview mode — metrics and stage counts reflect the sample recruiter session records rather than a live database." />

      {/* KPI Strip */}
      <section aria-label="Recruiting summary metrics" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="bg-surface/95 border border-border rounded-xl p-5 space-y-1"
          >
            <div className="text-xs font-medium text-text-muted">{item.label}</div>
            <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
              {item.value}
            </div>
            <div className="text-xs text-text-muted">{item.subtext}</div>
          </div>
        ))}
      </section>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Stage Distribution (mutually exclusive snapshot) */}
        <section className="lg:col-span-7 bg-surface/95 border border-border rounded-xl p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-text-main">Pipeline stage distribution</h2>
            <p className="text-xs text-text-muted">
              Mutually exclusive snapshot — each tracked candidate appears in their current stage only.
            </p>
          </div>

          {summary.totalCandidates === 0 ? (
            <div className="py-10 text-center text-sm text-text-muted">
              No candidates are currently in the pipeline.
            </div>
          ) : (
            <ul className="space-y-3.5" aria-label="Candidate count by pipeline stage">
              {PIPELINE_STAGES.map((stage) => {
                const count = summary.stageCounts[stage];
                const sharePercent =
                  summary.totalCandidates > 0
                    ? Math.round((count / summary.totalCandidates) * 100)
                    : 0;
                const widthPercent = Math.round((count / maxStageCount) * 100);

                return (
                  <li key={stage} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="font-medium text-text-main">{stage}</span>
                      <span className="font-mono text-xs text-text-muted tabular-nums whitespace-nowrap">
                        {count} {count === 1 ? 'candidate' : 'candidates'} ({sharePercent}%)
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-surface-subtle overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-300 ${STAGE_BAR_COLORS[stage]}`}
                        style={{ width: count > 0 ? `${Math.max(widthPercent, 4)}%` : '0%' }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Pipeline Summary & Quick Links */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
            <div className="px-5 py-4">
              <h2 className="text-base font-semibold text-text-main">Pipeline summary</h2>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Hire rate</div>
                <div className="text-xs text-text-muted">
                  {summary.hired} hired / {summary.totalCandidates} tracked
                </div>
              </div>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {summary.hireRate}%
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Offer + hired rate</div>
                <div className="text-xs text-text-muted">
                  {summary.offersOrHired} in offer or hired / {summary.totalCandidates} tracked
                </div>
              </div>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {summary.offerRate}%
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Awaiting screening</div>
                <div className="text-xs text-text-muted">Applied or ATS Passed</div>
              </div>
              <span className="font-mono font-semibold text-warning tabular-nums">
                {summary.awaitingReview}
              </span>
            </div>
            <div className="px-5 py-3.5 flex items-start justify-between gap-4 text-sm">
              <div>
                <div className="text-text-main">Jobs pending approval</div>
                <div className="text-xs text-text-muted">Waiting on admin review</div>
              </div>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {summary.pendingApprovalJobs}
              </span>
            </div>
          </section>

          <section className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
            <div className="px-5 py-4">
              <h2 className="text-base font-semibold text-text-main">Quick links</h2>
            </div>
            {[
              { label: 'Post a new job', action: 'Create listing', to: '/recruiter/post-job' },
              { label: 'Manage job postings', action: 'View listings', to: '/recruiter/jobs' },
              {
                label: 'Candidate evaluation',
                action: 'Open review',
                to: '/recruiter/candidate-performance',
              },
              { label: 'Company verification', action: 'Edit details', to: '/recruiter/profile' },
            ].map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="px-5 py-3 flex items-center justify-between gap-4 text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
              >
                <span>{link.label}</span>
                <span className="text-xs font-medium text-primary whitespace-nowrap">
                  {link.action}
                </span>
              </Link>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

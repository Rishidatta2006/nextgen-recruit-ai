import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, CheckCircle2, AlertCircle, X, RefreshCw } from 'lucide-react';
import {
  type ManageJobRecord,
  type RecruiterJobStatus,
  useRecruiterData,
} from '../../context/recruiterDataContextValue';
import { formatCalendarDate, getRelativePastLabel } from '../../lib/dateFormat';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';
import { useAuth } from '../../context/authContextValue';
import {
  JOB_TYPE_OPTIONS,
  RECRUITER_JOB_STATUS_ORDER,
  filterAndSortRecruiterJobs,
  formatJobDateOnly,
  getJobStatusDisplay,
  isApprovedJobDeadlinePassed,
  markUncertainJobListReviewed,
  type RecruiterJobSummaryRecord,
} from '../../types/recruiter';
import {
  closeRecruiterJob,
  fetchRecruiterJobs,
  formatRecruiterApiError,
  isRequestAborted,
} from '../../services/recruiterService';

interface SubmittedLocationState {
  justSubmittedJobId?: number;
  justSubmittedTitle?: string;
  justSubmittedMessage?: string;
}

export function LiveRecruiterManageJobs() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const userIdRef = useRef<number | null>(user?.user_id ?? null);
  useEffect(() => {
    userIdRef.current = user?.user_id ?? null;
  }, [user?.user_id]);
  const navState = location.state as SubmittedLocationState | null;

  const [jobs, setJobs] = useState<RecruiterJobSummaryRecord[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submissionNotice, setSubmissionNotice] = useState<string | null>(() => {
    if (!navState?.justSubmittedMessage && !navState?.justSubmittedTitle) return null;
    const titlePart = navState.justSubmittedTitle ? `"${navState.justSubmittedTitle}" ` : 'Your job ';
    return `${titlePart}was submitted and is pending administrator approval.`;
  });

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [jobTypeFilter, setJobTypeFilter] = useState<string>('All');
  const [confirmCloseJob, setConfirmCloseJob] = useState<RecruiterJobSummaryRecord | null>(null);
  const [closingJobId, setClosingJobId] = useState<number | null>(null);
  const [closeFeedback, setCloseFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const closingRef = useRef(false);

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);

  // Clear one-time navigation state so reloading doesn't repeat the confirmation banner
  useEffect(() => {
    if (navState?.justSubmittedJobId || navState?.justSubmittedTitle || navState?.justSubmittedMessage) {
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, navState, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    fetchRecruiterJobs(controller.signal)
      .then((records) => {
        if (reqIdRef.current === reqId) {
          setJobs(records);
          markUncertainJobListReviewed(userIdRef.current);
        }
      })
      .catch((err) => {
        if (!isRequestAborted(err) && reqIdRef.current === reqId) {
          setError(formatRecruiterApiError(err, 'jobs_load').message);
        }
      })
      .finally(() => {
        if (reqIdRef.current === reqId) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, []);

  const reloadJobs = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;

    setLoading(true);
    setError(null);
    try {
      const records = await fetchRecruiterJobs(controller.signal);
      if (reqIdRef.current === reqId) {
        setJobs(records);
        markUncertainJobListReviewed(userIdRef.current);
      }
    } catch (err) {
      if (!isRequestAborted(err) && reqIdRef.current === reqId) {
        setError(formatRecruiterApiError(err, 'jobs_load').message);
      }
    } finally {
      if (reqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, []);

  const filteredJobs = useMemo(() => {
    if (!jobs) return [];
    return filterAndSortRecruiterJobs(jobs, {
      search,
      statusFilter,
      jobTypeFilter,
    });
  }, [jobs, search, statusFilter, jobTypeFilter]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'All' || jobTypeFilter !== 'All';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('All');
    setJobTypeFilter('All');
  };

  const handleConfirmCloseJob = async () => {
    if (!confirmCloseJob || closingRef.current) return;
    closingRef.current = true;
    setClosingJobId(confirmCloseJob.job_id);
    setCloseFeedback(null);
    try {
      await closeRecruiterJob(confirmCloseJob.job_id);
      setCloseFeedback({
        ok: true,
        message: `Closed "${confirmCloseJob.title}". Existing applications are preserved.`,
      });
      setConfirmCloseJob(null);
      await reloadJobs();
    } catch (err) {
      setCloseFeedback({
        ok: false,
        message: formatRecruiterApiError(err, 'decision_mutation').message,
      });
      setConfirmCloseJob(null);
    } finally {
      closingRef.current = false;
      setClosingJobId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Manage jobs
          </h1>
          <p className="text-sm text-text-muted">
            Review approval status, application counts, and deadlines for your posted roles.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void reloadJobs()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <Link
            to="/recruiter/post-job"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Post a job
          </Link>
        </div>
      </div>

      {submissionNotice && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start justify-between gap-3 px-4 py-3 rounded-xl bg-surface border border-success/35 text-sm"
        >
          <div className="flex items-start gap-2.5 text-success min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{submissionNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSubmissionNotice(null)}
            aria-label="Dismiss confirmation"
            className="text-text-muted hover:text-text-main cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {error && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-danger/35 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void reloadJobs()}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="live-manage-jobs-search" className="sr-only">
              Search jobs by title, location, type, status, or ID
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="live-manage-jobs-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, location, status, or ID"
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>

          <div>
            <label htmlFor="live-manage-jobs-status" className="sr-only">
              Filter by approval status
            </label>
            <select
              id="live-manage-jobs-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-48 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              <option value="All">All statuses</option>
              {RECRUITER_JOB_STATUS_ORDER.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="live-manage-jobs-type" className="sr-only">
              Filter by job type
            </label>
            <select
              id="live-manage-jobs-type"
              value={jobTypeFilter}
              onChange={(e) => setJobTypeFilter(e.target.value)}
              className="w-full sm:w-40 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              <option value="All">All job types</option>
              {JOB_TYPE_OPTIONS.map((jt) => (
                <option key={jt} value={jt}>
                  {jt}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-text-muted shrink-0">
          {jobs && (
            <span className="font-mono tabular-nums whitespace-nowrap">
              Showing {filteredJobs.length} of {jobs.length}
            </span>
          )}
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {closeFeedback && (
        <div
          role={closeFeedback.ok ? 'status' : 'alert'}
          className={`rounded-lg border px-4 py-3 text-sm ${
            closeFeedback.ok
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-danger/30 bg-danger/10 text-danger'
          }`}
        >
          {closeFeedback.message}
        </div>
      )}

      {confirmCloseJob && (
        <div
          role="region"
          aria-label="Confirm closing job posting"
          className="rounded-xl border border-border bg-surface/95 p-4 space-y-3 text-sm"
        >
          <p className="text-text-main">
            Close <strong>{confirmCloseJob.title}</strong> (#{confirmCloseJob.job_id})? New
            applications will be blocked while existing applications and ongoing workflows remain
            preserved.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={closingJobId !== null}
              onClick={() => void handleConfirmCloseJob()}
              className="px-3.5 py-1.5 rounded-lg border border-danger/55 bg-danger/12 text-danger text-xs font-semibold hover:bg-danger/20 disabled:opacity-50 cursor-pointer"
            >
              {closingJobId === confirmCloseJob.job_id ? 'Closing...' : 'Confirm close job'}
            </button>
            <button
              type="button"
              disabled={closingJobId !== null}
              onClick={() => setConfirmCloseJob(null)}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && !jobs && !error && (
        <div className="bg-surface/95 border border-border rounded-xl p-8 text-sm text-text-muted">
          Loading job postings...
        </div>
      )}

      {/* Empty (no jobs posted at all) */}
      {!error && jobs && jobs.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No job postings yet</h2>
          <p className="text-sm text-text-muted">
            Once your company profile is verified, you can submit job listings for administrator approval.
          </p>
          <Link
            to="/recruiter/post-job"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Post a job
          </Link>
        </div>
      )}

      {/* Empty filtered result */}
      {!error && jobs && jobs.length > 0 && filteredJobs.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching jobs</h2>
          <p className="text-sm text-text-muted">
            No job postings match the current search and filter criteria.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      )}

      {/* Populated Table (Desktop) + Stacked Cards (Mobile) */}
      {!error && filteredJobs.length > 0 && (
        <div className="bg-surface/95 border border-border rounded-xl overflow-hidden">
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                  <th scope="col" className="py-3 px-5">Role</th>
                  <th scope="col" className="py-3 px-4">Status</th>
                  <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">Applications</th>
                  <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">ATS passed</th>
                  <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">Qualified</th>
                  <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">Deadline</th>
                  <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">Applicants</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-sm">
                {filteredJobs.map((job) => {
                  const statusDisplay = getJobStatusDisplay(job.status);
                  const deadlinePassed = isApprovedJobDeadlinePassed(job);
                  return (
                    <tr key={job.job_id} className="hover:bg-surface-hover/40 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-text-main">{job.title}</div>
                        <div className="text-xs text-text-muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono">#{job.job_id}</span>
                          <span>{job.location || 'Location not specified'}</span>
                          <span>{job.job_type || 'Type not specified'}</span>
                          {job.created_at && <span>Posted {formatCalendarDate(job.created_at)}</span>}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5">
                          <span className={`font-medium whitespace-nowrap text-xs ${statusDisplay.toneClass}`}>
                            {statusDisplay.label}
                          </span>
                          {deadlinePassed && (
                            <div className="text-xs text-text-muted whitespace-nowrap">
                              Deadline passed
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-text-main tabular-nums">
                        {job.total_applicants}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-text-muted tabular-nums">
                        {job.ats_passed_applicants}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-text-main tabular-nums">
                        {job.qualified_applicants}
                      </td>
                      <td className="py-3.5 px-4 text-right text-xs text-text-muted whitespace-nowrap">
                        {formatJobDateOnly(job.last_date)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {job.status === 'Approved' && (
                            <button
                              type="button"
                              disabled={closingJobId !== null}
                              onClick={() => setConfirmCloseJob(job)}
                              className="text-xs font-medium text-danger hover:underline disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              Close job
                            </button>
                          )}
                          {statusDisplay.isKnown ? (
                            <Link
                              to={`/recruiter/applicants?job_id=${job.job_id}`}
                              className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                            >
                              View Applicants
                            </Link>
                          ) : (
                            <span className="text-xs text-text-muted whitespace-nowrap">
                              Unavailable
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="lg:hidden divide-y divide-border text-sm">
            {filteredJobs.map((job) => {
              const statusDisplay = getJobStatusDisplay(job.status);
              const deadlinePassed = isApprovedJobDeadlinePassed(job);
              return (
                <li key={job.job_id} className="px-5 py-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-medium text-text-main break-words">{job.title}</div>
                      <div className="text-xs text-text-muted">
                        <span className="font-mono">#{job.job_id}</span>
                        {' · '}
                        {job.location || 'Location not specified'}
                        {' · '}
                        {job.job_type || 'Type not specified'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-medium text-xs whitespace-nowrap ${statusDisplay.toneClass}`}>
                        {statusDisplay.label}
                      </div>
                      {deadlinePassed && (
                        <div className="text-xs text-text-muted whitespace-nowrap">
                          Deadline passed
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                    <span className="font-mono tabular-nums text-text-main">
                      {job.total_applicants} {job.total_applicants === 1 ? 'application' : 'applications'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {job.ats_passed_applicants} ATS passed
                    </span>
                    <span className="font-mono tabular-nums text-text-main">
                      {job.qualified_applicants} qualified
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-muted">
                      <span>Deadline: {formatJobDateOnly(job.last_date)}</span>
                      {job.created_at && <span>Posted {formatCalendarDate(job.created_at)}</span>}
                    </div>
                    <div className="flex items-center gap-3">
                      {job.status === 'Approved' && (
                        <button
                          type="button"
                          disabled={closingJobId !== null}
                          onClick={() => setConfirmCloseJob(job)}
                          className="text-xs font-medium text-danger hover:underline disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          Close job
                        </button>
                      )}
                      {statusDisplay.isKnown ? (
                        <Link
                          to={`/recruiter/applicants?job_id=${job.job_id}`}
                          className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                        >
                          View Applicants
                        </Link>
                      ) : (
                        <span className="text-xs text-text-muted whitespace-nowrap">
                          Unavailable
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Approved job postings can be closed here. Editing, reopening, and deleting job postings are
        not yet supported. Job-level closures are not recorded in application-scoped audit logs.
      </p>
    </div>
  );
}

export default function ManageJobs() {
  const { jobs, updateJobStatus, deleteJob } = useRecruiterData();
  const feedbackTimerRef = useRef<number | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | RecruiterJobStatus>('All');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [jobToDelete, setJobToDelete] = useState<ManageJobRecord | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!jobToDelete) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setJobToDelete(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [jobToDelete]);

  const showFeedback = (result: { ok: boolean; message: string }) => {
    setFeedback(result);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
  };

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs
      .filter((job) => {
        const matchesSearch =
          !q ||
          job.title.toLowerCase().includes(q) ||
          job.department.toLowerCase().includes(q) ||
          job.location.toLowerCase().includes(q) ||
          job.id.toLowerCase().includes(q);
        const matchesStatus = statusFilter === 'All' || job.status === statusFilter;
        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime());
  }, [jobs, search, statusFilter]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'All';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('All');
  };

  const handleConfirmDelete = () => {
    if (!jobToDelete) return;
    showFeedback(deleteJob(jobToDelete.id));
    setJobToDelete(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Manage jobs
          </h1>
          <p className="text-sm text-text-muted">
            Monitor postings, update listing status, and open the candidate pipeline for any role.
          </p>
        </div>
        <Link
          to="/recruiter/post-job"
          className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap w-fit"
        >
          Post new job
        </Link>
      </div>

      <PreviewNotice message="Demo preview mode — status updates and deletions apply to this session only until connected to the backend API." />

      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          aria-live="polite"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm ${
            feedback.ok
              ? 'border-success/25 bg-success/10 text-success'
              : 'border-danger/25 bg-danger/10 text-danger'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="manage-jobs-search" className="sr-only">
              Search roles, departments, locations, or job IDs
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="manage-jobs-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search role, department, or ID"
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>
          <div>
            <label htmlFor="manage-jobs-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="manage-jobs-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | RecruiterJobStatus)}
              className="w-full sm:w-48 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              <option value="All">All statuses</option>
              <option value="Active">Active</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Draft">Draft</option>
              <option value="Closed">Closed</option>
            </select>
          </div>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-primary hover:underline cursor-pointer whitespace-nowrap self-start sm:self-center"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-surface/95 border border-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                <th scope="col" className="py-3 px-5">
                  Role
                </th>
                <th scope="col" className="py-3 px-4 hidden md:table-cell">
                  Department
                </th>
                <th scope="col" className="py-3 px-4 hidden sm:table-cell">
                  Location
                </th>
                <th scope="col" className="py-3 px-4">
                  Status
                </th>
                <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">
                  Applicants
                </th>
                <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredJobs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-5 text-center space-y-2">
                    <div className="text-sm font-medium text-text-main">
                      No matching job postings
                    </div>
                    <p className="text-xs text-text-muted">
                      Adjust your search or status filter to view other listings.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredJobs.map((job) => (
                    <tr key={job.id} className="hover:bg-surface-hover/40 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-text-main">{job.title}</div>
                        <div className="text-xs text-text-muted mt-0.5 flex flex-wrap items-center gap-x-2">
                          <span className="font-mono text-xs slashed-zero">{job.id}</span>
                          <span>{job.employmentType}</span>
                          <time
                            dateTime={job.postedAt}
                            title={formatCalendarDate(job.postedAt)}
                          >
                            {getRelativePastLabel(job.postedAt)}
                          </time>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-text-muted hidden md:table-cell">
                        {job.department}
                      </td>
                      <td className="py-3.5 px-4 text-text-muted hidden sm:table-cell">
                        {job.location}
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusLabel status={job.status} />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium text-text-main tabular-nums">
                        {job.applicants}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3 text-xs font-medium">
                          <Link
                            to={`/recruiter/applicants?role=${encodeURIComponent(job.title)}`}
                            className="text-text-main hover:text-primary hover:underline"
                          >
                            Pipeline
                          </Link>

                          {job.status === 'Active' && (
                            <button
                              type="button"
                              onClick={() => showFeedback(updateJobStatus(job.id, 'Closed'))}
                              className="text-primary hover:underline cursor-pointer"
                            >
                              Close
                            </button>
                          )}

                          {job.status === 'Draft' && (
                            <button
                              type="button"
                              onClick={() =>
                                showFeedback(updateJobStatus(job.id, 'Pending Approval'))
                              }
                              className="text-primary hover:underline cursor-pointer"
                            >
                              Submit for approval
                            </button>
                          )}

                          {job.status === 'Closed' && (
                            <button
                              type="button"
                              onClick={() => showFeedback(updateJobStatus(job.id, 'Active'))}
                              className="text-primary hover:underline cursor-pointer"
                            >
                              Activate
                            </button>
                          )}

                          <span className="h-3.5 w-px bg-border" aria-hidden="true" />

                          <button
                            type="button"
                            onClick={() => setJobToDelete(job)}
                            className="text-danger hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {jobToDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-job-title"
          onClick={() => setJobToDelete(null)}
        >
          <div
            className="w-full max-w-md bg-surface border border-border rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="delete-job-title" className="text-lg font-semibold text-text-main">
                Delete job posting?
              </h2>
              <button
                type="button"
                onClick={() => setJobToDelete(null)}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-text-muted leading-relaxed">
              This will remove{' '}
              <span className="font-medium text-text-main">{jobToDelete.title}</span> (
              <span className="font-mono text-xs">{jobToDelete.id}</span>) from your listings.
            </p>
            {jobToDelete.applicants > 0 && (
              <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border border-warning/30 bg-warning/10 text-xs text-text-main">
                <AlertCircle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  This posting currently lists{' '}
                  <strong className="font-mono">{jobToDelete.applicants}</strong> associated{' '}
                  {jobToDelete.applicants === 1 ? 'applicant' : 'applicants'}. Consider closing the
                  role instead of deleting it when connected to a live database.
                </span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setJobToDelete(null)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-lg bg-danger text-white text-sm font-semibold hover:bg-danger/90 cursor-pointer"
              >
                Delete posting
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

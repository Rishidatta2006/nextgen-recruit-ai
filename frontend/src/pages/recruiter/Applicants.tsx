import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, CheckCircle2, AlertCircle, X, RefreshCw } from 'lucide-react';
import {
  PIPELINE_STAGES,
  type PipelineCandidate,
  type PipelineStage,
  useRecruiterData,
} from '../../context/recruiterDataContextValue';
import { PreviewNotice } from '../../components/applicant/StatusBadge';
import { formatCalendarDate } from '../../lib/dateFormat';
import { useAuth } from '../../context/authContextValue';
import {
  RECRUITER_APPLICANT_FILTERS,
  RECRUITER_APPLICANT_FILTER_LABELS,
  buildCandidateReviewPath,
  filterRecruiterApplicants,
  formatAtsEvidence,
  formatExamEvidence,
  getApplicantStatusDisplay,
  getJobStatusDisplay,
  parsePositiveIntParam,
  parseRecruiterApplicantFilter,
  type RecruiterApplicantFilter,
  type RecruiterApplicantsData,
  type RecruiterJobSummaryRecord,
} from '../../types/recruiter';
import {
  fetchRecruiterApplicants,
  fetchRecruiterJobs,
  formatRecruiterApiError,
  isRequestAborted,
} from '../../services/recruiterService';

const CONSEQUENTIAL_STAGES: PipelineStage[] = ['Offer', 'Hired', 'Rejected'];

export function LiveRecruiterApplicants() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;
  const [searchParams, setSearchParams] = useSearchParams();

  const rawJobParam = searchParams.get('job_id');
  const parsedJobIdParam = parsePositiveIntParam(rawJobParam);
  const invalidJobParam = rawJobParam !== null && rawJobParam.trim() !== '' && parsedJobIdParam === null;
  const activeFilter: RecruiterApplicantFilter = parseRecruiterApplicantFilter(
    searchParams.get('filter')
  );

  const [jobs, setJobs] = useState<RecruiterJobSummaryRecord[] | null>(null);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState<string | null>(null);

  const [applicantsData, setApplicantsData] = useState<RecruiterApplicantsData | null>(null);
  const [applicantsLoading, setApplicantsLoading] = useState(false);
  const [applicantsError, setApplicantsError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const jobsAbortRef = useRef<AbortController | null>(null);
  const appsAbortRef = useRef<AbortController | null>(null);
  const jobsReqIdRef = useRef(0);
  const appsReqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  useEffect(() => {
    mountedRef.current = true;
    const controller = new AbortController();
    jobsAbortRef.current = controller;
    const reqId = ++jobsReqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    fetchRecruiterJobs(controller.signal)
      .then((records) => {
        if (
          !mountedRef.current ||
          jobsReqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        setJobs(records);
      })
      .catch((err) => {
        if (
          isRequestAborted(err) ||
          !mountedRef.current ||
          jobsReqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        setJobsError(formatRecruiterApiError(err, 'jobs_load').message);
      })
      .finally(() => {
        if (
          mountedRef.current &&
          jobsReqIdRef.current === reqId &&
          sessionKeyRef.current === activeSessionKey
        ) {
          setJobsLoading(false);
        }
      });

    return () => {
      mountedRef.current = false;
      controller.abort();
      appsAbortRef.current?.abort();
    };
  }, []);

  const ownedSelectedJob = useMemo(() => {
    if (!jobs || jobs.length === 0) return null;
    if (parsedJobIdParam !== null) {
      return jobs.find((j) => j.job_id === parsedJobIdParam) ?? null;
    }
    if (invalidJobParam) return null;
    return jobs[0];
  }, [jobs, parsedJobIdParam, invalidJobParam]);

  const unauthorizedJobSelection = Boolean(
    !jobsLoading && !jobsError && jobs && parsedJobIdParam !== null && !ownedSelectedJob
  );

  const selectedJobId = ownedSelectedJob?.job_id ?? null;

  useEffect(() => {
    appsAbortRef.current?.abort();
    if (!selectedJobId) return;

    const controller = new AbortController();
    appsAbortRef.current = controller;
    const reqId = ++appsReqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    fetchRecruiterApplicants(selectedJobId, activeFilter, controller.signal)
      .then((data) => {
        if (
          !mountedRef.current ||
          appsReqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        setApplicantsData(data);
        setApplicantsError(null);
      })
      .catch((err) => {
        if (
          isRequestAborted(err) ||
          !mountedRef.current ||
          appsReqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        setApplicantsData(null);
        setApplicantsError(formatRecruiterApiError(err, 'applicants_load').message);
      })
      .finally(() => {
        if (
          mountedRef.current &&
          appsReqIdRef.current === reqId &&
          sessionKeyRef.current === activeSessionKey
        ) {
          setApplicantsLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [selectedJobId, activeFilter]);

  const reloadJobs = useCallback(async () => {
    jobsAbortRef.current?.abort();
    const controller = new AbortController();
    jobsAbortRef.current = controller;
    const reqId = ++jobsReqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    setJobsLoading(true);
    setJobsError(null);
    try {
      const records = await fetchRecruiterJobs(controller.signal);
      if (
        !mountedRef.current ||
        jobsReqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setJobs(records);
    } catch (err) {
      if (
        isRequestAborted(err) ||
        !mountedRef.current ||
        jobsReqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setJobsError(formatRecruiterApiError(err, 'jobs_load').message);
    } finally {
      if (
        mountedRef.current &&
        jobsReqIdRef.current === reqId &&
        sessionKeyRef.current === activeSessionKey
      ) {
        setJobsLoading(false);
      }
    }
  }, []);

  const reloadApplicants = useCallback(async () => {
    if (!selectedJobId) return;
    appsAbortRef.current?.abort();
    const controller = new AbortController();
    appsAbortRef.current = controller;
    const reqId = ++appsReqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    setApplicantsLoading(true);
    setApplicantsError(null);
    try {
      const data = await fetchRecruiterApplicants(selectedJobId, activeFilter, controller.signal);
      if (
        !mountedRef.current ||
        appsReqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setApplicantsData(data);
    } catch (err) {
      if (
        isRequestAborted(err) ||
        !mountedRef.current ||
        appsReqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      setApplicantsData(null);
      setApplicantsError(formatRecruiterApiError(err, 'applicants_load').message);
    } finally {
      if (
        mountedRef.current &&
        appsReqIdRef.current === reqId &&
        sessionKeyRef.current === activeSessionKey
      ) {
        setApplicantsLoading(false);
      }
    }
  }, [selectedJobId, activeFilter]);

  const handleJobChange = (nextJobId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('job_id', nextJobId);
    setApplicantsData(null);
    setApplicantsError(null);
    setApplicantsLoading(true);
    setSearchQuery('');
    setSearchParams(next, { replace: true });
  };

  const handleFilterChange = (nextFilter: RecruiterApplicantFilter) => {
    const next = new URLSearchParams(searchParams);
    if (selectedJobId) {
      next.set('job_id', String(selectedJobId));
    }
    if (nextFilter === 'all') {
      next.delete('filter');
    } else {
      next.set('filter', nextFilter);
    }
    if (selectedJobId) {
      setApplicantsData(null);
      setApplicantsError(null);
      setApplicantsLoading(true);
    }
    setSearchParams(next, { replace: true });
  };

  const clearInvalidJobSelection = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('job_id');
    setApplicantsData(null);
    setApplicantsError(null);
    if (jobs && jobs.length > 0) {
      setApplicantsLoading(true);
    }
    setSearchParams(next, { replace: true });
  };

  // Match displayed payload strictly to the currently selected job & filter
  const matchedApplicantsData =
    applicantsData &&
    selectedJobId !== null &&
    applicantsData.job_id === selectedJobId &&
    applicantsData.filter_applied === activeFilter
      ? applicantsData
      : null;

  const isWaitingForApplicants = Boolean(
    selectedJobId !== null && (applicantsLoading || (!matchedApplicantsData && !applicantsError))
  );

  const visibleApplicants = useMemo(() => {
    if (!matchedApplicantsData) return [];
    return filterRecruiterApplicants(matchedApplicantsData.applicants, searchQuery);
  }, [matchedApplicantsData, searchQuery]);

  const hasSearchOrFilter = searchQuery.trim() !== '' || activeFilter !== 'all';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Applicants
          </h1>
          <p className="text-sm text-text-muted">
            Review applications for your job postings and open a candidate to manage interviews or record decisions. Assessment scores are advisory evidence only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (selectedJobId) {
                void reloadApplicants();
              } else {
                void reloadJobs();
              }
            }}
            disabled={jobsLoading || isWaitingForApplicants}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw
              className={`w-4 h-4 ${jobsLoading || isWaitingForApplicants ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
          <Link
            to="/recruiter/jobs"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Manage jobs
          </Link>
        </div>
      </div>

      {/* Jobs Load Error */}
      {jobsError && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-danger/35 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{jobsError}</span>
          </div>
          <button
            type="button"
            onClick={() => void reloadJobs()}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry jobs
          </button>
        </section>
      )}

      {/* Jobs Loading */}
      {jobsLoading && !jobs && !jobsError && (
        <div className="bg-surface border border-border rounded-xl p-8 text-sm text-text-muted">
          Loading your job postings...
        </div>
      )}

      {/* Recruiter has zero jobs */}
      {!jobsLoading && !jobsError && jobs && jobs.length === 0 && (
        <div className="bg-surface border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No job postings yet</h2>
          <p className="text-sm text-text-muted">
            Post a job after your company profile is verified to start receiving applications.
          </p>
          <Link
            to="/recruiter/post-job"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Post a job
          </Link>
        </div>
      )}

      {/* Invalid or unauthorized job_id query parameter */}
      {!jobsLoading && !jobsError && jobs && jobs.length > 0 && (invalidJobParam || unauthorizedJobSelection) && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-danger/35 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {invalidJobParam
                ? 'The requested job identifier is invalid.'
                : 'The requested job posting was not found or does not belong to your account.'}
            </span>
          </div>
          <button
            type="button"
            onClick={clearInvalidJobSelection}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Select an available job
          </button>
        </section>
      )}

      {/* Controls: Job selector, Filter, Search */}
      {!jobsError && jobs && jobs.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 space-y-1">
            <label htmlFor="live-applicants-job" className="block text-xs font-medium text-text-muted">
              Job posting
            </label>
            <select
              id="live-applicants-job"
              value={selectedJobId !== null ? String(selectedJobId) : ''}
              onChange={(e) => handleJobChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              {selectedJobId === null && (
                <option value="" disabled>
                  Select a job posting
                </option>
              )}
              {jobs.map((job) => {
                const st = getJobStatusDisplay(job.status);
                return (
                  <option key={job.job_id} value={String(job.job_id)}>
                    {job.title} (#{job.job_id} — {st.label}, {job.total_applicants}{' '}
                    {job.total_applicants === 1 ? 'application' : 'applications'})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label htmlFor="live-applicants-filter" className="block text-xs font-medium text-text-muted">
              Pipeline filter
            </label>
            <select
              id="live-applicants-filter"
              value={activeFilter}
              onChange={(e) => handleFilterChange(e.target.value as RecruiterApplicantFilter)}
              className="w-full h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              {RECRUITER_APPLICANT_FILTERS.map((f) => (
                <option key={f} value={f}>
                  {RECRUITER_APPLICANT_FILTER_LABELS[f]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 space-y-1">
            <label htmlFor="live-applicants-search" className="block text-xs font-medium text-text-muted">
              Search returned records
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="live-applicants-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Name, email, status, or ID"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
              />
            </div>
          </div>
        </div>
      )}

      {/* Result Count & Clear */}
      {selectedJobId !== null && matchedApplicantsData && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-muted">
          <span className="font-mono tabular-nums">
            Showing {visibleApplicants.length} of {matchedApplicantsData.total_shown}{' '}
            {RECRUITER_APPLICANT_FILTER_LABELS[activeFilter].toLowerCase()} for{' '}
            <span className="font-sans text-text-main font-medium">
              {matchedApplicantsData.job_title}
            </span>
          </span>
          {hasSearchOrFilter && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                if (activeFilter !== 'all') {
                  handleFilterChange('all');
                }
              }}
              className="font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              Reset filter &amp; search
            </button>
          )}
        </div>
      )}

      {/* Applicants Error */}
      {selectedJobId !== null && applicantsError && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-danger/35 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{applicantsError}</span>
          </div>
          <button
            type="button"
            onClick={() => void reloadApplicants()}
            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry applicants
          </button>
        </section>
      )}

      {/* Applicants Loading */}
      {isWaitingForApplicants && !applicantsError && (
        <div className="bg-surface border border-border rounded-xl p-8 text-sm text-text-muted">
          Loading applications...
        </div>
      )}

      {/* Empty states */}
      {selectedJobId !== null &&
        !isWaitingForApplicants &&
        !applicantsError &&
        matchedApplicantsData &&
        matchedApplicantsData.applicants.length === 0 && (
          <div className="bg-surface border border-border rounded-xl p-10 text-center space-y-2.5">
            <h2 className="text-base font-semibold text-text-main">
              {activeFilter === 'all'
                ? 'No applications received yet'
                : 'No applications match this filter'}
            </h2>
            <p className="text-sm text-text-muted">
              {activeFilter === 'all'
                ? 'Applications submitted for this job posting will appear here.'
                : 'Switch to All applications to inspect all submitted records without score-based filtering.'}
            </p>
            {activeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => handleFilterChange('all')}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
              >
                Show all applications
              </button>
            )}
          </div>
        )}

      {selectedJobId !== null &&
        !isWaitingForApplicants &&
        !applicantsError &&
        matchedApplicantsData &&
        matchedApplicantsData.applicants.length > 0 &&
        visibleApplicants.length === 0 && (
          <div className="bg-surface border border-border rounded-xl p-10 text-center space-y-2.5">
            <h2 className="text-base font-semibold text-text-main">No matching applicants</h2>
            <p className="text-sm text-text-muted">
              No loaded applications match your current search query.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
            >
              Clear search
            </button>
          </div>
        )}

      {/* Read-only Applicants Table (Desktop) + Stacked Cards (Mobile) */}
      {selectedJobId !== null &&
        !isWaitingForApplicants &&
        !applicantsError &&
        matchedApplicantsData &&
        visibleApplicants.length > 0 && (
          <div className="bg-surface border border-border rounded-xl overflow-hidden">
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                    <th scope="col" className="py-3 px-5">Candidate</th>
                    <th scope="col" className="py-3 px-4">Status</th>
                    <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">ATS score*</th>
                    <th scope="col" className="py-3 px-4 text-right whitespace-nowrap">Exam score*</th>
                    <th scope="col" className="py-3 px-4 whitespace-nowrap">Resume</th>
                    <th scope="col" className="py-3 px-4 whitespace-nowrap">Applied</th>
                    <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {visibleApplicants.map((app) => {
                    const status = getApplicantStatusDisplay(app);
                    const ats = formatAtsEvidence(app, matchedApplicantsData.ats_threshold);
                    const exam = formatExamEvidence(app, matchedApplicantsData.exam_pass_threshold);
                    return (
                      <tr key={app.application_id} className="hover:bg-surface-hover/40 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-medium text-text-main">{app.applicant_name}</div>
                          <div className="text-xs text-text-muted mt-0.5 flex flex-wrap items-center gap-x-2">
                            <span className="font-mono">#{app.application_id}</span>
                            {app.email && <span className="break-all">{app.email}</span>}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="space-y-0.5">
                            <div className={`text-xs font-medium whitespace-nowrap ${status.toneClass}`}>
                              {status.label}
                            </div>
                            {status.detail && (
                              <div className="text-xs text-text-muted whitespace-nowrap">
                                {status.detail}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-text-main tabular-nums whitespace-nowrap">
                          {ats.valueText}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-text-main tabular-nums whitespace-nowrap">
                          {exam.valueText}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-muted whitespace-nowrap">
                          {app.has_resume ? 'On file' : 'Not uploaded'}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-muted whitespace-nowrap">
                          {app.applied_at ? formatCalendarDate(app.applied_at) : 'Unavailable'}
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <Link
                            to={buildCandidateReviewPath(
                              matchedApplicantsData.job_id,
                              app.application_id,
                              activeFilter
                            )}
                            className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                          >
                            Review candidate
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="lg:hidden divide-y divide-border text-sm">
              {visibleApplicants.map((app) => {
                const status = getApplicantStatusDisplay(app);
                const ats = formatAtsEvidence(app, matchedApplicantsData.ats_threshold);
                const exam = formatExamEvidence(app, matchedApplicantsData.exam_pass_threshold);
                return (
                  <li key={app.application_id} className="px-5 py-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium text-text-main break-words">
                          {app.applicant_name}
                        </div>
                        <div className="text-xs text-text-muted break-all">
                          <span className="font-mono">#{app.application_id}</span>
                          {app.email ? ` · ${app.email}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={`text-xs font-medium whitespace-nowrap ${status.toneClass}`}>
                          {status.label}
                        </div>
                        {status.detail && (
                          <div className="text-xs text-text-muted whitespace-nowrap">
                            {status.detail}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-muted">
                      <span>
                        ATS*: <span className="font-mono text-text-main tabular-nums">{ats.valueText}</span>
                      </span>
                      <span>
                        Exam*: <span className="font-mono text-text-main tabular-nums">{exam.valueText}</span>
                      </span>
                      <span>Resume: {app.has_resume ? 'On file' : 'Not uploaded'}</span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-xs text-text-muted">
                        Applied {app.applied_at ? formatCalendarDate(app.applied_at) : 'Unavailable'}
                      </span>
                      <Link
                        to={buildCandidateReviewPath(
                          matchedApplicantsData.job_id,
                          app.application_id,
                          activeFilter
                        )}
                        className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                      >
                        Review candidate
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

      <p className="text-xs text-text-muted leading-relaxed">
        *Assessment values are advisory evidence only and must be considered alongside human review. Open a candidate review to manage interview invitations, scheduling, rescheduling, or final human decisions. Resume download requires a separate authorized backend endpoint.
      </p>
    </div>
  );
}

export default function Applicants() {
  const { candidates, moveCandidateStage } = useRecruiterData();
  const [searchParams, setSearchParams] = useSearchParams();
  const feedbackTimerRef = useRef<number | null>(null);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [activeColumn, setActiveColumn] = useState<PipelineStage | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState(() => searchParams.get('role') ?? 'All');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    candidate: PipelineCandidate;
    nextStage: PipelineStage;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingMove) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingMove(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingMove]);

  const showFeedback = (result: { ok: boolean; message: string }) => {
    setFeedback(result);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
  };

  const roles = useMemo(
    () => ['All', ...Array.from(new Set(candidates.map((c) => c.role)))],
    [candidates]
  );

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((c) => {
      const matchesSearch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q);
      const matchesRole = roleFilter === 'All' || c.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [candidates, searchQuery, roleFilter]);

  const hasFilters = searchQuery.trim() !== '' || roleFilter !== 'All';

  const clearFilters = () => {
    setSearchQuery('');
    setRoleFilter('All');
    if (searchParams.has('role')) {
      const next = new URLSearchParams(searchParams);
      next.delete('role');
      setSearchParams(next, { replace: true });
    }
  };

  const requestStageMove = (id: string, nextStage: PipelineStage) => {
    const candidate = candidates.find((c) => c.id === id);
    if (!candidate || candidate.status === nextStage) return;

    if (CONSEQUENTIAL_STAGES.includes(nextStage)) {
      setPendingMove({ candidate, nextStage });
      return;
    }

    showFeedback(moveCandidateStage(id, nextStage));
  };

  const confirmPendingMove = () => {
    if (!pendingMove) return;
    const timestamp = new Date().toLocaleString();
    showFeedback(
      moveCandidateStage(
        pendingMove.candidate.id,
        pendingMove.nextStage,
        `Moved to ${pendingMove.nextStage} by recruiter on ${timestamp} (preview session).`
      )
    );
    setPendingMove(null);
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedId(id);
  };

  const handleDrop = (e: React.DragEvent, stage: PipelineStage) => {
    e.preventDefault();
    setActiveColumn(null);
    const id = e.dataTransfer.getData('text/plain');
    setDraggedId(null);
    if (id) {
      requestStageMove(id, stage);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Hiring pipeline
          </h1>
          <p className="text-sm text-text-muted">
            Drag candidates between stages or use the stage selector on each card. Match percentages
            are advisory sample values and never replace recruiter review.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative">
            <label htmlFor="pipeline-search" className="sr-only">
              Search candidates
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="pipeline-search"
              type="search"
              placeholder="Search name, role, or location"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-64 h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>
          <div>
            <label htmlFor="pipeline-role" className="sr-only">
              Filter by role
            </label>
            <select
              id="pipeline-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="w-full sm:w-52 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r === 'All' ? 'All roles' : r}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <PreviewNotice message="Demo preview mode — stage changes persist for this session only until connected to the FastAPI pipeline API." />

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

      {hasFilters && (
        <div className="flex items-center justify-between gap-3 text-xs text-text-muted">
          <span>
            Showing {filteredCandidates.length} of {candidates.length} candidate
            {candidates.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={clearFilters}
            className="font-medium text-primary hover:underline cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      )}

      {filteredCandidates.length === 0 ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching candidates</h2>
          <p className="text-sm text-text-muted">
            Adjust your search or clear the active role filter to see all pipeline records.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {PIPELINE_STAGES.map((stage) => {
            const stageCandidates = filteredCandidates.filter((c) => c.status === stage);
            const isOver = activeColumn === stage;

            return (
              <section
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (!isOver) setActiveColumn(stage);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setActiveColumn(null);
                  }
                }}
                onDrop={(e) => handleDrop(e, stage)}
                aria-label={`${stage} stage`}
                className={`bg-surface/95 border rounded-xl transition-colors ${
                  isOver ? 'border-primary bg-primary/[0.04]' : 'border-border'
                }`}
              >
                <div className="px-5 py-3 border-b border-border flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-text-main">{stage}</h2>
                  <span className="text-xs font-mono text-text-muted tabular-nums">
                    {stageCandidates.length}
                  </span>
                </div>

                {stageCandidates.length === 0 ? (
                  <div className="px-5 py-4 text-xs text-text-muted">
                    No candidates in {stage.toLowerCase()}. Drag a card here or select this stage from
                    a candidate dropdown.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {stageCandidates.map((candidate) => (
                      <article
                        key={candidate.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, candidate.id)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setActiveColumn(null);
                        }}
                        className={`px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-surface-hover/35 transition-colors cursor-grab active:cursor-grabbing ${
                          draggedId === candidate.id ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className="w-9 h-9 rounded-lg bg-surface-subtle border border-border text-xs font-semibold text-text-main flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            {candidate.initials}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                              <h3 className="text-sm font-semibold text-text-main">
                                {candidate.name}
                              </h3>
                              <span
                                title="Illustrative advisory score — not sole basis for hiring decisions"
                                className="text-xs font-mono text-text-muted tabular-nums"
                              >
                                {candidate.sampleMatchScore}% sample match
                              </span>
                            </div>
                            <p className="text-xs text-text-muted">
                              {candidate.role} — {candidate.location}, {candidate.experience}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={`stage-${candidate.id}`}
                              className="text-xs text-text-muted"
                            >
                              Stage
                            </label>
                            <select
                              id={`stage-${candidate.id}`}
                              value={candidate.status}
                              onChange={(e) =>
                                requestStageMove(candidate.id, e.target.value as PipelineStage)
                              }
                              className="h-9 px-2.5 rounded-md bg-bg border border-border text-xs text-text-main focus:border-primary"
                            >
                              {PIPELINE_STAGES.map((option) => (
                                <option key={option} value={option}>
                                  {option}
                                </option>
                              ))}
                            </select>
                          </div>
                          <Link
                            to={`/recruiter/candidate-performance?candidate=${encodeURIComponent(
                              candidate.id
                            )}`}
                            className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                          >
                            {candidate.hasEvaluation ? 'Review evaluation' : 'Open profile'}
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Confirmation Dialog for Offer / Hired / Rejected */}
      {pendingMove && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stage-confirm-title"
          onClick={() => setPendingMove(null)}
        >
          <div
            className="w-full max-w-md bg-surface border border-border rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="stage-confirm-title" className="text-lg font-semibold text-text-main">
                Confirm stage change
              </h2>
              <button
                type="button"
                onClick={() => setPendingMove(null)}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-text-muted leading-relaxed">
              Move <span className="font-medium text-text-main">{pendingMove.candidate.name}</span>{' '}
              from <span className="font-medium text-text-main">{pendingMove.candidate.status}</span>{' '}
              to <span className="font-medium text-text-main">{pendingMove.nextStage}</span>?
            </p>
            <p className="text-xs text-text-muted">
              Confirm that this transition reflects manual recruiter review and required approval
              steps. Changes are stored for this preview session only.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingMove(null)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPendingMove}
                className={`px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer ${
                  pendingMove.nextStage === 'Rejected'
                    ? 'bg-danger hover:bg-danger/90'
                    : 'bg-primary hover:bg-primary-hover'
                }`}
              >
                Confirm move
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

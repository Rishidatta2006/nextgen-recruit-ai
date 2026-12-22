import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Bookmark, Check, AlertCircle, RefreshCw } from 'lucide-react';
import { useApplicantData } from '../../context/applicantDataContextValue';
import { useAuth } from '../../context/authContextValue';
import {
  applyForJob,
  fetchApplicantApplications,
  fetchApplicantProfile,
  fetchApprovedJobs,
} from '../../services/applicantService';
import { normalizeApiError } from '../../services/apiErrors';
import {
  formatDateOnly,
  formatNaiveDateTime,
  isAppliedJobId,
  isDateOnlyExpired,
  parseSkillsCsv,
  type ApplicantApplicationRecord,
  type ApplicantProfileRecord,
  type ApprovedJobRecord,
} from '../../types/applicant';
import { formatCalendarDate, getRelativePastLabel } from '../../lib/dateFormat';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

/**
 * Authenticated production Browse Jobs page backed by GET /jobs/approved,
 * GET /applicant/applications (job_id applied detection), and POST /applicant/apply/{job_id}.
 */
export function LiveApplicantJobs() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestIdRef = useRef(0);
  const applyingIdsRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  const activeUserIdRef = useRef<number | undefined>(user?.user_id);

  useEffect(() => {
    mountedRef.current = true;
    activeUserIdRef.current = user?.user_id;
    return () => {
      mountedRef.current = false;
    };
  }, [user?.user_id]);

  const [jobs, setJobs] = useState<ApprovedJobRecord[] | null>(null);
  const [applications, setApplications] = useState<ApplicantApplicationRecord[] | null>(null);
  const [profile, setProfile] = useState<ApplicantProfileRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState(() => searchParams.get('query') ?? '');
  const [locationFilter, setLocationFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [levelFilter, setLevelFilter] = useState('All');
  const [expandedIds, setExpandedIds] = useState<number[]>([]);
  const [applyingJobId, setApplyingJobId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    const reqId = (requestIdRef.current += 1);
    setLoading(true);
    setError(null);
    try {
      const [jobsRes, appsRes, profRes] = await Promise.all([
        fetchApprovedJobs(signal),
        fetchApplicantApplications(signal),
        fetchApplicantProfile(signal),
      ]);
      if (signal?.aborted || requestIdRef.current !== reqId) return;
      setJobs(jobsRes);
      setApplications(appsRes);
      setProfile(profRes);
    } catch (err) {
      if (signal?.aborted || requestIdRef.current !== reqId) return;
      setError(normalizeApiError(err).message);
    } finally {
      if (!signal?.aborted && requestIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      setJobs(null);
      setApplications(null);
      setProfile(null);
      void loadData(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [loadData, user?.user_id]);

  const locations = useMemo(() => {
    const values = (jobs ?? []).map((j) => j.location?.trim()).filter(Boolean) as string[];
    return ['All', ...Array.from(new Set(values))];
  }, [jobs]);

  const jobTypes = useMemo(() => {
    const values = (jobs ?? []).map((j) => j.job_type?.trim()).filter(Boolean) as string[];
    return ['All', ...Array.from(new Set(values))];
  }, [jobs]);

  const skillLevels = useMemo(() => {
    const values = (jobs ?? []).map((j) => j.required_skill_level?.trim()).filter(Boolean) as string[];
    return ['All', ...Array.from(new Set(values))];
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const list = jobs ?? [];
    const q = search.trim().toLowerCase();
    return list
      .filter((job) => {
        const matchesSearch =
          !q ||
          job.title.toLowerCase().includes(q) ||
          job.company.toLowerCase().includes(q) ||
          (job.location ?? '').toLowerCase().includes(q) ||
          job.required_skills.toLowerCase().includes(q) ||
          job.description.toLowerCase().includes(q);
        const matchesLoc = locationFilter === 'All' || (job.location ?? '') === locationFilter;
        const matchesType = typeFilter === 'All' || (job.job_type ?? '') === typeFilter;
        const matchesLevel =
          levelFilter === 'All' || (job.required_skill_level ?? '') === levelFilter;
        return matchesSearch && matchesLoc && matchesType && matchesLevel;
      })
      .sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''));
  }, [jobs, search, locationFilter, typeFilter, levelFilter]);

  const activeFilters = useMemo(() => {
    const list: string[] = [];
    if (search.trim()) list.push(`Search: "${search.trim()}"`);
    if (locationFilter !== 'All') list.push(`Location: ${locationFilter}`);
    if (typeFilter !== 'All') list.push(`Type: ${typeFilter}`);
    if (levelFilter !== 'All') list.push(`Skill level: ${levelFilter}`);
    return list;
  }, [search, locationFilter, typeFilter, levelFilter]);

  const clearFilters = () => {
    setSearch('');
    setLocationFilter('All');
    setTypeFilter('All');
    setLevelFilter('All');
    if (searchParams.has('query')) {
      const next = new URLSearchParams(searchParams);
      next.delete('query');
      setSearchParams(next, { replace: true });
    }
  };

  const handleApply = async (job: ApprovedJobRecord) => {
    if (applyingIdsRef.current.has(job.job_id)) return;
    applyingIdsRef.current.add(job.job_id);
    setApplyingJobId(job.job_id);
    setFeedback(null);
    const submitUserId = activeUserIdRef.current;

    try {
      const res = await applyForJob(job.job_id);
      if (!mountedRef.current || activeUserIdRef.current !== submitUserId) return;
      const updatedApps = await fetchApplicantApplications();
      if (!mountedRef.current || activeUserIdRef.current !== submitUserId) return;
      setApplications(updatedApps);
      setFeedback({
        ok: true,
        message: `${res.message} (Application #${res.application_id} — ATS evaluation pending).`,
      });
    } catch (err) {
      if (!mountedRef.current || activeUserIdRef.current !== submitUserId) return;
      setFeedback({ ok: false, message: normalizeApiError(err).message });
    } finally {
      applyingIdsRef.current.delete(job.job_id);
      if (mountedRef.current && activeUserIdRef.current === submitUserId) {
        setApplyingJobId(null);
      }
    }
  };

  const toggleDescription = (jobId: number) => {
    setExpandedIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Open positions
          </h1>
          <p className="text-sm text-text-muted">
            Approved, non-expired openings sorted by most recently posted.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-sm text-text-muted font-mono tabular-nums" aria-live="polite">
            {jobs ? `${filteredJobs.length} ${filteredJobs.length === 1 ? 'role' : 'roles'} shown` : '—'}
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {!loading && !error && !profile && (
        <div
          role="note"
          className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs text-text-main flex flex-wrap items-center justify-between gap-2"
        >
          <span>Create your applicant profile before applying for jobs.</span>
          <Link to="/applicant/profile" className="font-semibold text-primary hover:underline">
            Complete profile
          </Link>
        </div>
      )}

      {!loading && !error && profile && !profile.resume_path?.trim() && (
        <div
          role="note"
          className="rounded-lg border border-border bg-surface-subtle/70 px-4 py-2.5 text-xs text-text-muted flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Resume upload is optional to apply, but uploading a PDF resume on your profile is
            recommended for screening completeness.
          </span>
          <Link to="/applicant/profile" className="font-medium text-primary hover:underline">
            Upload PDF resume
          </Link>
        </div>
      )}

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
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="bg-surface/95 border border-border rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-6 space-y-1">
            <label htmlFor="live-jobs-search" className="block text-xs font-medium text-text-muted">
              Search
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="live-jobs-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Title, company, location, or skill"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
              />
            </div>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="live-jobs-location" className="block text-xs font-medium text-text-muted">
              Location
            </label>
            <select
              id="live-jobs-location"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc === 'All' ? 'All locations' : loc}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="live-jobs-type" className="block text-xs font-medium text-text-muted">
              Job type
            </label>
            <select
              id="live-jobs-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              {jobTypes.map((type) => (
                <option key={type} value={type}>
                  {type === 'All' ? 'All types' : type}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="live-jobs-level" className="block text-xs font-medium text-text-muted">
              Skill level
            </label>
            <select
              id="live-jobs-level"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              {skillLevels.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl === 'All' ? 'All levels' : lvl}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <p className="text-xs text-text-muted">
              Active filters:{' '}
              <span className="font-medium text-text-main">{activeFilters.join(', ')}</span>
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      {loading && !jobs ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center text-sm text-text-muted">
          Loading open positions...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-surface/95 border border-danger/30 rounded-xl p-10 text-center space-y-3"
        >
          <AlertCircle className="w-6 h-6 text-danger mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-text-main">Unable to load jobs</p>
          <p className="text-xs text-text-muted">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching jobs</h2>
          <p className="text-sm text-text-muted">
            {activeFilters.length > 0
              ? 'Adjust your search or clear active filters to view all openings.'
              : 'No approved open positions are currently accepting applications.'}
          </p>
          {activeFilters.length > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
          {filteredJobs.map((job) => {
            const isApplied = isAppliedJobId(applications ?? [], job.job_id);
            const isExpired = isDateOnlyExpired(job.last_date);
            const isExpanded = expandedIds.includes(job.job_id);
            const isApplying = applyingJobId === job.job_id;
            const parsedSkills = parseSkillsCsv(job.required_skills);

            return (
              <article
                key={job.job_id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5 hover:bg-surface-hover/30 transition-colors"
              >
                <div className="space-y-2 max-w-3xl min-w-0">
                  <div className="space-y-1">
                    <h2 className="text-lg font-semibold text-text-main">{job.title}</h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-text-muted">
                      <span className="font-medium text-text-main/90">{job.company}</span>
                      {job.location && <span>{job.location}</span>}
                      {job.job_type && <span>{job.job_type}</span>}
                      {job.required_skill_level && <span>{job.required_skill_level}</span>}
                      {job.experience_required && <span>{job.experience_required}</span>}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p
                      className={`text-sm text-text-muted leading-relaxed ${
                        isExpanded ? '' : 'line-clamp-2'
                      }`}
                    >
                      {job.description}
                    </p>
                    {job.description.length > 130 && (
                      <button
                        type="button"
                        onClick={() => toggleDescription(job.job_id)}
                        className="text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        {isExpanded ? 'Show less' : 'Show more'}
                      </button>
                    )}
                  </div>
                  {parsedSkills.length > 0 && (
                    <p className="text-xs text-text-muted pt-0.5">
                      Required skills:{' '}
                      <span className="text-text-main">{parsedSkills.join(', ')}</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0 lg:min-w-[190px]">
                  <div className="text-left lg:text-right">
                    <div className="text-sm font-semibold font-mono text-text-main tabular-nums">
                      {job.salary?.trim() ? job.salary : 'Not disclosed'}
                    </div>
                    <div className="text-xs text-text-muted mt-0.5">
                      Deadline: {formatDateOnly(job.last_date)}
                    </div>
                    {job.created_at && (
                      <div className="text-[11px] text-text-muted mt-0.5 font-mono tabular-nums">
                        Posted {formatNaiveDateTime(job.created_at)}
                      </div>
                    )}
                  </div>
                  <div>
                    {isApplied ? (
                      <span className="h-9 px-1 inline-flex items-center">
                        <StatusLabel status="Applied" className="text-sm" />
                      </span>
                    ) : isExpired ? (
                      <span className="h-9 px-1 inline-flex items-center text-xs font-medium text-text-muted">
                        Deadline passed
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isApplying || !profile}
                        aria-busy={isApplying}
                        onClick={() => void handleApply(job)}
                        className="h-9 px-4 rounded-lg text-sm font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap bg-primary text-primary-fg hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                      >
                        {isApplying ? 'Applying...' : 'Apply'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Development-only preview Jobs page using synthetic ApplicantDataContext.
 */
export default function Jobs() {
  const { jobs, savedJobIds, appliedJobIds, toggleSaveJob, applyToJob } = useApplicantData();
  const [searchParams, setSearchParams] = useSearchParams();
  const feedbackTimerRef = useRef<number | null>(null);

  const [search, setSearch] = useState(() => searchParams.get('query') ?? '');
  const [locationFilter, setLocationFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [experienceFilter, setExperienceFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'recent' | 'salary'>('recent');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [expandedDescriptions, setExpandedDescriptions] = useState<string[]>([]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const showFeedback = (result: { ok: boolean; message: string }) => {
    setFeedback(result);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
  };

  const locations = useMemo(
    () => ['All', ...Array.from(new Set(jobs.map((j) => j.location)))],
    [jobs]
  );
  const employmentTypes = useMemo(
    () => ['All', ...Array.from(new Set(jobs.map((j) => j.employmentType)))],
    [jobs]
  );
  const experienceLevels = useMemo(
    () => ['All', ...Array.from(new Set(jobs.map((j) => j.experience)))],
    [jobs]
  );

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs
      .filter((job) => {
        const matchesSearch =
          !q ||
          job.title.toLowerCase().includes(q) ||
          job.company.toLowerCase().includes(q) ||
          job.location.toLowerCase().includes(q) ||
          job.skills.some((s) => s.toLowerCase().includes(q));
        const matchesLocation = locationFilter === 'All' || job.location === locationFilter;
        const matchesType = typeFilter === 'All' || job.employmentType === typeFilter;
        const matchesExp = experienceFilter === 'All' || job.experience === experienceFilter;
        return matchesSearch && matchesLocation && matchesType && matchesExp;
      })
      .sort((a, b) =>
        sortBy === 'salary'
          ? b.salaryMin - a.salaryMin
          : new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime()
      );
  }, [jobs, search, locationFilter, typeFilter, experienceFilter, sortBy]);

  const activeFilters = useMemo(() => {
    const list: string[] = [];
    if (search.trim()) list.push(`Search: "${search.trim()}"`);
    if (locationFilter !== 'All') list.push(`Location: ${locationFilter}`);
    if (typeFilter !== 'All') list.push(`Type: ${typeFilter}`);
    if (experienceFilter !== 'All') list.push(`Level: ${experienceFilter}`);
    if (sortBy === 'salary') list.push('Sort: Highest salary');
    return list;
  }, [search, locationFilter, typeFilter, experienceFilter, sortBy]);

  const clearFilters = () => {
    setSearch('');
    setLocationFilter('All');
    setTypeFilter('All');
    setExperienceFilter('All');
    setSortBy('recent');
    if (searchParams.has('query')) {
      const next = new URLSearchParams(searchParams);
      next.delete('query');
      setSearchParams(next, { replace: true });
    }
  };

  const toggleDescription = (id: string) => {
    setExpandedDescriptions((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Open positions
          </h1>
          <p className="text-sm text-text-muted">
            Search and filter available openings by role, location, employment type, or experience level.
          </p>
        </div>
        <div className="text-sm text-text-muted font-mono tabular-nums" aria-live="polite">
          {filteredJobs.length} {filteredJobs.length === 1 ? 'role' : 'roles'} shown
        </div>
      </div>

      <PreviewNotice />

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
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="bg-surface/95 border border-border rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-4 space-y-1">
            <label htmlFor="jobs-search" className="block text-xs font-medium text-text-muted">
              Search
            </label>
            <div className="relative">
              <Search
                className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="jobs-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Title, company, or skill"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
              />
            </div>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="jobs-location" className="block text-xs font-medium text-text-muted">
              Location
            </label>
            <select
              id="jobs-location"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc === 'All' ? 'All locations' : loc}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="jobs-type" className="block text-xs font-medium text-text-muted">
              Employment type
            </label>
            <select
              id="jobs-type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              {employmentTypes.map((type) => (
                <option key={type} value={type}>
                  {type === 'All' ? 'All types' : type}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="jobs-exp" className="block text-xs font-medium text-text-muted">
              Experience
            </label>
            <select
              id="jobs-exp"
              value={experienceFilter}
              onChange={(e) => setExperienceFilter(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              {experienceLevels.map((level) => (
                <option key={level} value={level}>
                  {level === 'All' ? 'All levels' : level}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2 space-y-1">
            <label htmlFor="jobs-sort" className="block text-xs font-medium text-text-muted">
              Sort by
            </label>
            <select
              id="jobs-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'salary')}
              className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
            >
              <option value="recent">Most recent</option>
              <option value="salary">Highest salary</option>
            </select>
          </div>
        </div>

        {activeFilters.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <p className="text-xs text-text-muted">
              Active filters:{' '}
              <span className="font-medium text-text-main">{activeFilters.join(', ')}</span>
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      {filteredJobs.length === 0 ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching jobs</h2>
          <p className="text-sm text-text-muted">
            Adjust your search or clear active filters to view all openings.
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
        <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
          {filteredJobs.map((job) => {
            const isSaved = savedJobIds.includes(job.id);
            const isApplied = appliedJobIds.includes(job.id);
            const isExpanded = expandedDescriptions.includes(job.id);
            return (
              <article
                key={job.id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5 hover:bg-surface-hover/30 transition-colors"
              >
                <div className="space-y-2 max-w-3xl min-w-0">
                  <div className="space-y-1">
                    <h2 className="text-lg font-semibold text-text-main">{job.title}</h2>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-text-muted">
                      <span className="font-medium text-text-main/90">{job.company}</span>
                      <span>
                        {job.location} ({job.arrangement})
                      </span>
                      <span>{job.employmentType}</span>
                      <span>{job.experience}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <p
                      className={`text-sm text-text-muted leading-relaxed ${
                        isExpanded ? '' : 'line-clamp-2'
                      }`}
                    >
                      {job.description}
                    </p>
                    {job.description.length > 130 && (
                      <button
                        type="button"
                        onClick={() => toggleDescription(job.id)}
                        className="text-xs font-medium text-primary hover:underline cursor-pointer"
                      >
                        {isExpanded ? 'Show less' : 'Show more'}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-text-muted pt-0.5">
                    Skills: <span className="text-text-main">{job.skills.join(', ')}</span>
                  </p>
                </div>

                <div className="flex flex-row lg:flex-col items-center lg:items-end justify-between gap-3 shrink-0 lg:min-w-[180px]">
                  <div className="text-left lg:text-right">
                    <div className="text-sm font-semibold font-mono text-text-main tabular-nums">
                      {job.salaryLabel}
                    </div>
                    <div className="text-xs text-text-muted mt-0.5">
                      Posted{' '}
                      <time dateTime={job.postedAt} title={formatCalendarDate(job.postedAt)}>
                        {getRelativePastLabel(job.postedAt)}
                      </time>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => showFeedback(toggleSaveJob(job.id))}
                      aria-label={isSaved ? `Remove ${job.title} from saved jobs` : `Save ${job.title}`}
                      aria-pressed={isSaved}
                      className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        isSaved
                          ? 'border-primary/40 bg-primary/10 text-primary'
                          : 'border-border bg-surface text-text-muted hover:text-text-main hover:bg-surface-hover'
                      }`}
                    >
                      <Bookmark
                        className={`w-3.5 h-3.5 shrink-0 ${isSaved ? 'fill-current' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                    {isApplied ? (
                      <span className="h-9 px-1 inline-flex items-center">
                        <StatusLabel status="Applied" className="text-sm" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => showFeedback(applyToJob(job.id))}
                        className="h-9 px-4 rounded-lg text-sm font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap bg-primary text-primary-fg hover:bg-primary-hover cursor-pointer"
                      >
                        Apply
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Bookmark, Check, AlertCircle } from 'lucide-react';
import { useApplicantData } from '../../context/ApplicantDataContext';
import { formatCalendarDate, getRelativePastLabel } from '../../lib/dateFormat';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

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

      {/* Filters Toolbar */}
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

      {/* Results List */}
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

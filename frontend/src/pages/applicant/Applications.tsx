import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Search, ChevronDown, ChevronUp, Check, XCircle, MinusCircle, RefreshCw, AlertCircle } from 'lucide-react';
import {
  type ApplicationStatus,
  useApplicantData,
} from '../../context/applicantDataContextValue';
import { useAuth } from '../../context/authContextValue';
import { fetchApplicantApplications } from '../../services/applicantService';
import { fetchAssessmentAvailability } from '../../services/assessmentService';
import { normalizeApiError } from '../../services/apiErrors';
import {
  UNAVAILABLE_ASSESSMENT_AVAILABILITY,
  type AssessmentAvailability,
} from '../../types/assessment';
import {
  CANONICAL_APPLICATION_STATUSES,
  formatNaiveDateTime,
  getDisplayRejectionReason,
  hasEvaluatedAtsScore,
  type ApplicantApplicationRecord,
  type CanonicalApplicationStatus,
} from '../../types/applicant';
import { formatCalendarDate, getRelativePastLabel } from '../../lib/dateFormat';
import { resolvePortalPath } from '../../lib/portalPath';
import { ApplicationStatusBadge, PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

const LIVE_FILTER_OPTIONS: Array<'All' | CanonicalApplicationStatus> = [
  'All',
  ...CANONICAL_APPLICATION_STATUSES,
];

/**
 * Authenticated production Applications page backed by GET /applicant/applications.
 * Uses canonical backend statuses directly without competing frontend derivation.
 */
export function LiveApplicantApplications() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialSelected = searchParams.get('selected');

  const [applications, setApplications] = useState<ApplicantApplicationRecord[] | null>(null);
  const [availability, setAvailability] = useState<AssessmentAvailability>(
    UNAVAILABLE_ASSESSMENT_AVAILABILITY
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | CanonicalApplicationStatus>('All');
  const [expandedId, setExpandedId] = useState<number | null>(() => {
    if (initialSelected && /^\d+$/.test(initialSelected)) {
      return Number.parseInt(initialSelected, 10);
    }
    return null;
  });
  const requestIdRef = useRef(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const reqId = (requestIdRef.current += 1);
    setLoading(true);
    setError(null);
    try {
      const [rows, flags] = await Promise.all([
        fetchApplicantApplications(signal),
        fetchAssessmentAvailability(signal),
      ]);
      if (signal?.aborted || requestIdRef.current !== reqId) return;
      setApplications(rows);
      setAvailability(flags);
    } catch (err) {
      if (signal?.aborted || requestIdRef.current !== reqId) return;
      setApplications(null);
      setAvailability(UNAVAILABLE_ASSESSMENT_AVAILABILITY);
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
      setApplications(null);
      setAvailability(UNAVAILABLE_ASSESSMENT_AVAILABILITY);
      void load(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [load, user?.user_id]);

  const filtered = useMemo(() => {
    const list = applications ?? [];
    const q = search.trim().toLowerCase();
    return list
      .filter((item) => {
        const matchesSearch =
          !q ||
          item.job_title.toLowerCase().includes(q) ||
          item.company.toLowerCase().includes(q) ||
          String(item.application_id).includes(q);
        const matchesStatus = statusFilter === 'All' || item.status === statusFilter;
        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => (b.applied_at ?? '').localeCompare(a.applied_at ?? ''));
  }, [applications, search, statusFilter]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'All';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('All');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Applications
          </h1>
          <p className="text-sm text-text-muted">
            View recorded statuses, screening progress, and available assessment feedback.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <Link
            to="/applicant/jobs"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap w-fit"
          >
            Browse jobs
          </Link>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="live-apps-search" className="sr-only">
            Search applications by role, company, or ID
          </label>
          <Search
            className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="live-apps-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by role, company, or ID"
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
          />
        </div>

        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0"
          role="group"
          aria-label="Filter applications by status"
        >
          {LIVE_FILTER_OPTIONS.map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-fg border-primary'
                    : 'bg-surface border-border text-text-muted hover:text-text-main hover:bg-surface-hover'
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>
      </div>

      {loading && !applications ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center text-sm text-text-muted">
          Loading applications...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-surface/95 border border-danger/30 rounded-xl p-10 text-center space-y-3"
        >
          <AlertCircle className="w-6 h-6 text-danger mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-text-main">Unable to load applications</p>
          <p className="text-xs text-text-muted">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No applications found</h2>
          <p className="text-sm text-text-muted">
            {hasFilters
              ? 'No records match your current search or status filter.'
              : 'You have not submitted any applications yet.'}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
            >
              Clear filters
            </button>
          ) : (
            <Link
              to="/applicant/jobs"
              className="inline-flex px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover"
            >
              Browse jobs
            </Link>
          )}
        </div>
      ) : (
        <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
          {filtered.map((app) => {
            const isExpanded = expandedId === app.application_id;
            const panelId = `live-app-details-${app.application_id}`;
            const atsEvaluated = hasEvaluatedAtsScore(app);

            return (
              <div key={app.application_id}>
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : app.application_id)}
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  className="w-full text-left px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-hover/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="text-sm font-semibold text-text-main">{app.job_title}</span>
                      <span className="text-xs font-mono text-text-muted/80 tabular-nums">
                        #{app.application_id}
                      </span>
                      {app.interview_scheduled && <StatusLabel status="Scheduled" />}
                    </div>
                    <div className="text-xs text-text-muted">
                      {app.company}
                      {app.applied_at ? `, applied ${formatNaiveDateTime(app.applied_at)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <ApplicationStatusBadge status={app.status} />
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-text-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-text-muted" aria-hidden="true" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div
                    id={panelId}
                    className="px-5 pb-5 pt-4 bg-surface-subtle/40 border-t border-border space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                      <div className="space-y-0.5">
                        <div className="text-xs text-text-muted">Automated ATS screening</div>
                        <div className="font-mono font-semibold text-text-main tabular-nums">
                          {atsEvaluated ? `${Math.round(app.ats_score)}%` : 'Pending / unavailable'}
                        </div>
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-xs text-text-muted">Technical exam score</div>
                        <div className="font-mono font-semibold text-text-main tabular-nums">
                          {app.exam_score !== null ? `${Math.round(app.exam_score)}%` : 'Unavailable'}
                        </div>
                      </div>
                      <div className="space-y-0.5">
                        <div className="text-xs text-text-muted">Active interview</div>
                        <div className="text-sm font-medium text-text-main">
                          {app.interview_scheduled ? 'Scheduled' : 'None active'}
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const displayReason = getDisplayRejectionReason(app);
                      return displayReason ? (
                        <p className="text-xs text-text-muted leading-relaxed">
                          {displayReason}
                        </p>
                      ) : null;
                    })()}

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {app.has_rejection_feedback && (
                        <Link
                          to={`/applicant/feedback/${app.application_id}`}
                          className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
                        >
                          View feedback
                        </Link>
                      )}
                      {app.status === 'ATS Passed' &&
                        (availability.mcq_enabled ? (
                          <Link
                            to={`/applicant/exam/${app.application_id}`}
                            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
                          >
                            Open assessment
                          </Link>
                        ) : (
                          <span className="px-3 py-1.5 rounded-lg border border-border bg-surface-subtle/60 text-xs text-text-muted whitespace-nowrap">
                            Assessment currently disabled
                          </span>
                        ))}
                      {app.interview_scheduled && (
                        <Link
                          to="/applicant/interviews"
                          className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
                        >
                          Open interviews
                        </Link>
                      )}
                      {app.shortlisted &&
                        app.status !== 'Selected' &&
                        app.status !== 'Rejected' &&
                        (availability.ai_interview_enabled ? (
                          <Link
                            to={`/applicant/ai-interview/${app.application_id}`}
                            className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
                          >
                            Open text interview
                          </Link>
                        ) : (
                          <span className="px-3 py-1.5 rounded-lg border border-border bg-surface-subtle/60 text-xs text-text-muted whitespace-nowrap">
                            Text AI interview currently disabled
                          </span>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const STAGES = ['Applied', 'Review', 'Shortlisted', 'Interview', 'Decision'];

const PREVIEW_FILTER_OPTIONS: Array<'All' | ApplicationStatus> = [
  'All',
  'Interview scheduled',
  'Shortlisted',
  'Under review',
  'Applied',
  'Rejected',
  'Withdrawn',
];

/**
 * Development-only preview Applications page using synthetic ApplicantDataContext.
 * All internal CTA hrefs stay inside `/__preview/applicant/*` via resolvePortalPath.
 */
export default function Applications() {
  const location = useLocation();
  const { applications } = useApplicantData();
  const [searchParams] = useSearchParams();
  const initialSelected = searchParams.get('selected');
  const p = (target: string) => resolvePortalPath(location.pathname, target);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | ApplicationStatus>('All');
  const [expandedId, setExpandedId] = useState<string | null>(
    () => initialSelected || applications[0]?.id || null
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications
      .filter((item) => {
        const matchesSearch =
          !q ||
          item.role.toLowerCase().includes(q) ||
          item.company.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q);
        const matchesStatus = statusFilter === 'All' || item.status === statusFilter;
        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [applications, search, statusFilter]);

  const hasFilters = search.trim() !== '' || statusFilter !== 'All';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('All');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Applications
          </h1>
          <p className="text-sm text-text-muted">
            Monitor the current stage and latest recorded status for each application.
          </p>
        </div>
        <Link
          to={p('/applicant/jobs')}
          className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap w-fit"
        >
          Browse jobs
        </Link>
      </div>

      <PreviewNotice />

      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="apps-search" className="sr-only">
            Search applications by role, company, or ID
          </label>
          <Search
            className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="apps-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by role, company, or ID"
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
          />
        </div>

        <div
          className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0"
          role="group"
          aria-label="Filter applications by status"
        >
          {PREVIEW_FILTER_OPTIONS.map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-fg border-primary'
                    : 'bg-surface border-border text-text-muted hover:text-text-main hover:bg-surface-hover'
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No applications found</h2>
          <p className="text-sm text-text-muted">
            {hasFilters
              ? 'No records match your current search or status filter.'
              : 'You have not submitted any applications yet.'}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
            >
              Clear filters
            </button>
          ) : (
            <Link
              to={p('/applicant/jobs')}
              className="inline-flex px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover"
            >
              Browse jobs
            </Link>
          )}
        </div>
      ) : (
        <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
          {filtered.map((app) => {
            const isExpanded = expandedId === app.id;
            const isClosed = app.status === 'Rejected' || app.status === 'Withdrawn';
            const panelId = `app-details-${app.id}`;

            return (
              <div key={app.id}>
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : app.id)}
                  aria-expanded={isExpanded}
                  aria-controls={panelId}
                  className="w-full text-left px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-hover/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="text-sm font-semibold text-text-main">{app.role}</span>
                      <span className="text-xs font-mono text-text-muted/80 tabular-nums">
                        {app.id}
                      </span>
                    </div>
                    <div className="text-xs text-text-muted">
                      {app.company} — {app.location}, applied{' '}
                      <time dateTime={app.appliedAt}>{formatCalendarDate(app.appliedAt)}</time>,
                      updated{' '}
                      <time dateTime={app.updatedAt} title={formatCalendarDate(app.updatedAt)}>
                        {getRelativePastLabel(app.updatedAt)}
                      </time>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <ApplicationStatusBadge status={app.status} />
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-text-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-text-muted" aria-hidden="true" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div
                    id={panelId}
                    className="px-5 pb-5 pt-4 bg-surface-subtle/40 border-t border-border space-y-4"
                  >
                    {isClosed ? (
                      <div
                        className={`flex items-start gap-2.5 px-3.5 py-2.5 rounded-lg border text-sm ${
                          app.status === 'Rejected'
                            ? 'border-danger/25 bg-danger/10 text-danger'
                            : 'border-border bg-surface text-text-muted'
                        }`}
                      >
                        {app.status === 'Rejected' ? (
                          <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <MinusCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="space-y-0.5">
                          <div className="font-medium">
                            {app.status === 'Rejected'
                              ? `Closed at ${STAGES[app.stageIndex] ?? 'review'} stage`
                              : 'Application withdrawn'}
                          </div>
                          <p className="text-xs opacity-90">
                            This application is no longer progressing toward a decision.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <ol
                        className="grid grid-cols-5 gap-2"
                        aria-label={`Progress for ${app.role}`}
                      >
                        {STAGES.map((stage, idx) => {
                          const isConfirmedCompleted = idx <= app.stageConfirmedThrough;
                          const isCurrent = idx === app.stageIndex;
                          const isUnconfirmedPrior =
                            idx < app.stageIndex && idx > app.stageConfirmedThrough;

                          return (
                            <li
                              key={stage}
                              aria-current={isCurrent ? 'step' : undefined}
                              className="space-y-1.5 min-w-0"
                            >
                              <div
                                className={`h-1.5 rounded-full ${
                                  isCurrent
                                    ? 'bg-primary'
                                    : isConfirmedCompleted
                                    ? 'bg-success'
                                    : isUnconfirmedPrior
                                    ? 'bg-primary/35'
                                    : 'bg-border'
                                }`}
                              />
                              <div className="flex items-center gap-1 min-w-0">
                                {isConfirmedCompleted && !isCurrent && (
                                  <Check
                                    className="w-3 h-3 text-success shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                                <span
                                  className={`text-xs truncate ${
                                    isCurrent
                                      ? 'font-semibold text-primary'
                                      : isConfirmedCompleted
                                      ? 'font-medium text-text-main'
                                      : 'text-text-muted'
                                  }`}
                                >
                                  {stage}
                                </span>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <p className="text-sm text-text-muted leading-relaxed max-w-2xl">
                        {app.note}
                      </p>
                      {app.status === 'Interview scheduled' && (
                        <Link
                          to={p('/applicant/interviews')}
                          className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap w-fit shrink-0"
                        >
                          Open interviews
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

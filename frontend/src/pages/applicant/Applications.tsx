import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, ChevronDown, ChevronUp, Check, XCircle, MinusCircle } from 'lucide-react';
import {
  type ApplicationStatus,
  useApplicantData,
} from '../../context/ApplicantDataContext';
import { formatCalendarDate, getRelativePastLabel } from '../../lib/dateFormat';
import { ApplicationStatusBadge, PreviewNotice } from '../../components/applicant/StatusBadge';

const STAGES = ['Applied', 'Review', 'Shortlisted', 'Interview', 'Decision'];

const FILTER_OPTIONS: Array<'All' | ApplicationStatus> = [
  'All',
  'Interview scheduled',
  'Shortlisted',
  'Under review',
  'Applied',
  'Rejected',
  'Withdrawn',
];

export default function Applications() {
  const { applications } = useApplicantData();
  const [searchParams] = useSearchParams();
  const initialSelected = searchParams.get('selected');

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
          to="/applicant/jobs"
          className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap w-fit"
        >
          Browse jobs
        </Link>
      </div>

      <PreviewNotice />

      {/* Toolbar */}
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
          {FILTER_OPTIONS.map((status) => {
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

      {/* Results */}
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
                              <div className="sr-only">
                                {isCurrent
                                  ? 'Current stage'
                                  : isConfirmedCompleted
                                  ? 'Completed'
                                  : isUnconfirmedPrior
                                  ? 'Prior stage not separately confirmed'
                                  : 'Upcoming'}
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
                          to="/applicant/interviews"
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, Eye, RefreshCw, Search, X } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { StatusLabel } from '../../components/applicant/StatusBadge';
import { AdminJobReviewDialog } from '../../components/admin/AdminJobReviewDialog';
import {
  canApprovePendingJob,
  canRejectPendingJob,
  filterPendingJobs,
  formatJobCreatedAt,
  formatJobDeadlineLabel,
  formatJobDisplayTitle,
  getJobApprovalBlockers,
  parseJobSkillsList,
  type AdminJobAction,
  type AdminPendingJob,
} from '../../types/admin';
import {
  fetchPendingJobs,
  formatAdminDirectoryApiError,
  formatJobMutationError,
  isAdminRequestAborted,
  submitJobReviewDecision,
} from '../../services/adminService';

interface LockedRecordState {
  kind: 'conflict' | 'uncertain' | 'succeeded_refresh_failed' | 'stale_refresh_failed';
  message: string;
}

interface DialogState {
  sessionKey: string;
  job: AdminPendingJob;
  mode: 'details' | AdminJobAction;
  errorMessage: string | null;
}

interface NoticeBanner {
  sessionKey: string;
  tone: 'success' | 'warning' | 'error';
  message: string;
}

function ensureSentencePeriod(message: string): string {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

export function LiveJobApprovals() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    rows: AdminPendingJob[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorState, setErrorState] = useState<{
    sessionKey: string;
    message: string;
  } | null>(null);
  const [notice, setNotice] = useState<NoticeBanner | null>(null);
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [submittingId, setSubmittingId] = useState<number | null>(null);
  const [lockedState, setLockedState] = useState<{
    sessionKey: string;
    records: Record<number, LockedRecordState>;
  }>({ sessionKey, records: {} });

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);
  const mutationInFlightRef = useRef(false);
  const openerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const rows = useMemo(
    () => (snapshot?.sessionKey === sessionKey ? snapshot.rows : null),
    [snapshot, sessionKey]
  );
  const loadError = errorState?.sessionKey === sessionKey ? errorState.message : null;
  const activeNotice = notice?.sessionKey === sessionKey ? notice : null;
  const activeDialog = dialog?.sessionKey === sessionKey ? dialog : null;
  const lockedRecords = useMemo(
    () => (lockedState.sessionKey === sessionKey ? lockedState.records : {}),
    [lockedState, sessionKey]
  );
  const isBusy = loading || refreshing;

  const lockRecord = useCallback((jobId: number, state: LockedRecordState) => {
    const activeKey = sessionKeyRef.current;
    setLockedState((prev) => ({
      sessionKey: activeKey,
      records: {
        ...(prev.sessionKey === activeKey ? prev.records : {}),
        [jobId]: state,
      },
    }));
  }, []);

  const loadPendingList = useCallback(
    async (options?: {
      isRefresh?: boolean;
      preserveNotice?: boolean;
    }): Promise<AdminPendingJob[] | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++reqIdRef.current;
      const activeKey = sessionKeyRef.current;

      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorState(null);
      if (!options?.preserveNotice) {
        setNotice(null);
      }

      try {
        const result = await fetchPendingJobs(controller.signal);
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return null;
        }
        setSnapshot({ sessionKey: activeKey, rows: result });
        setErrorState(null);
        setLockedState({ sessionKey: activeKey, records: {} });
        return result;
      } catch (err) {
        if (
          isAdminRequestAborted(err) ||
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return null;
        }
        const mapped = formatAdminDirectoryApiError(err, 'pending job postings');
        if (mapped.kind === 'invalid') {
          setSnapshot(null);
        }
        setErrorState({ sessionKey: activeKey, message: mapped.message });
        return null;
      } finally {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeKey
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeKey = sessionKeyRef.current;

    fetchPendingJobs(controller.signal)
      .then((result) => {
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return;
        }
        setSnapshot({ sessionKey: activeKey, rows: result });
        setErrorState(null);
        setLockedState({ sessionKey: activeKey, records: {} });
      })
      .catch((err) => {
        if (
          isAdminRequestAborted(err) ||
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return;
        }
        const mapped = formatAdminDirectoryApiError(err, 'pending job postings');
        if (mapped.kind === 'invalid') {
          setSnapshot(null);
        }
        setErrorState({ sessionKey: activeKey, message: mapped.message });
      })
      .finally(() => {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeKey
        ) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [sessionKey]);

  const openDialog = (
    job: AdminPendingJob,
    mode: 'details' | AdminJobAction,
    trigger: HTMLElement | null
  ) => {
    if (mutationInFlightRef.current || lockedRecords[job.job_id]) {
      return;
    }
    openerRef.current = trigger;
    // Capture exact snapshot (including jv1. revision) when dialog opens.
    setDialog({
      sessionKey: sessionKeyRef.current,
      job: { ...job },
      mode,
      errorMessage: null,
    });
  };

  const closeDialog = useCallback(() => {
    if (mutationInFlightRef.current) return;
    setDialog(null);
  }, []);

  const handleConfirmDecision = async (action: AdminJobAction) => {
    if (mutationInFlightRef.current) return;
    const currentDialog = activeDialog;
    if (!currentDialog) return;

    const target = currentDialog.job;
    const activeKey = sessionKeyRef.current;

    if (action === 'approve' && !canApprovePendingJob(target)) {
      setDialog((prev) =>
        prev && prev.sessionKey === activeKey
          ? {
              ...prev,
              errorMessage:
                getJobApprovalBlockers(target)[0] ||
                'This job cannot be approved under current backend prerequisites.',
            }
          : prev
      );
      return;
    }
    if (action === 'reject' && !canRejectPendingJob(target)) {
      setDialog((prev) =>
        prev && prev.sessionKey === activeKey
          ? {
              ...prev,
              errorMessage:
                'A valid job review revision is unavailable. Close this dialog and refresh the pending list.',
            }
          : prev
      );
      return;
    }

    mutationInFlightRef.current = true;
    setSubmittingId(target.job_id);
    setNotice(null);

    try {
      const result = await submitJobReviewDecision({
        jobId: target.job_id,
        action,
        reviewRevision: target.review_revision,
      });

      if (!mountedRef.current || sessionKeyRef.current !== activeKey) {
        return;
      }

      const displayTitle = formatJobDisplayTitle(target.title, target.job_id);
      const formattedMessage = ensureSentencePeriod(result.message);
      setDialog(null);

      lockRecord(target.job_id, {
        kind: 'succeeded_refresh_failed',
        message: 'Decision recorded on the server; refreshing pending jobs...',
      });

      const refreshed = await loadPendingList({
        isRefresh: true,
        preserveNotice: true,
      });

      if (!mountedRef.current || sessionKeyRef.current !== activeKey) {
        return;
      }

      if (refreshed !== null) {
        setNotice({
          sessionKey: activeKey,
          tone: 'success',
          message: `${displayTitle}: ${formattedMessage} No email, audit log entry, or in-app notification is sent by this endpoint.`,
        });
      } else {
        lockRecord(target.job_id, {
          kind: 'succeeded_refresh_failed',
          message:
            'Decision was recorded on the server, but the updated pending jobs list could not be loaded. Refresh before taking further action.',
        });
        setNotice({
          sessionKey: activeKey,
          tone: 'warning',
          message: `${displayTitle}: ${formattedMessage} However, the updated pending jobs list could not be refreshed. Use Refresh to verify the latest queue.`,
        });
      }
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) {
        return;
      }

      const mapped = formatJobMutationError(err, action);
      const displayTitle = formatJobDisplayTitle(target.title, target.job_id);

      if (mapped.kind === 'rate_limit') {
        setDialog((prev) =>
          prev && prev.sessionKey === activeKey
            ? { ...prev, errorMessage: mapped.message }
            : prev
        );
        return;
      }

      if (mapped.kind === 'auth') {
        setDialog(null);
        setNotice({
          sessionKey: activeKey,
          tone: 'error',
          message: mapped.message,
        });
        return;
      }

      setDialog(null);
      const lockKind: LockedRecordState['kind'] =
        mapped.kind === 'conflict' ? 'conflict' : 'uncertain';

      if (mapped.lockRecord) {
        lockRecord(target.job_id, {
          kind: lockKind,
          message: mapped.message,
        });
      }

      if (mapped.requiresRefresh) {
        const refreshed = await loadPendingList({
          isRefresh: true,
          preserveNotice: true,
        });

        if (!mountedRef.current || sessionKeyRef.current !== activeKey) {
          return;
        }

        if (refreshed !== null) {
          const stillPending = refreshed.some((j) => j.job_id === target.job_id);
          if (mapped.kind === 'conflict') {
            setNotice({
              sessionKey: activeKey,
              tone: 'warning',
              message: stillPending
                ? `${displayTitle}: ${ensureSentencePeriod(mapped.message)} The refreshed pending record is shown below and requires a new review before deciding.`
                : `${displayTitle}: ${ensureSentencePeriod(mapped.message)} This job is no longer pending according to the refreshed list.`,
            });
          } else {
            setNotice({
              sessionKey: activeKey,
              tone: 'warning',
              message: stillPending
                ? `${displayTitle}: ${ensureSentencePeriod(mapped.message)} After refreshing, the job still appears pending. Review carefully before submitting again.`
                : `${displayTitle}: ${ensureSentencePeriod(mapped.message)} After refreshing, this job is no longer in the pending queue.`,
            });
          }
        } else {
          lockRecord(target.job_id, {
            kind: mapped.kind === 'conflict' ? 'stale_refresh_failed' : 'uncertain',
            message:
              'Authoritative refresh failed. This review remains locked until you successfully refresh the pending jobs list.',
          });
          setNotice({
            sessionKey: activeKey,
            tone: 'error',
            message: `${displayTitle}: ${ensureSentencePeriod(mapped.message)} Automatic refresh also failed, so this review remains locked until you refresh.`,
          });
        }
      } else {
        setNotice({
          sessionKey: activeKey,
          tone: 'error',
          message: `${displayTitle}: ${ensureSentencePeriod(mapped.message)}`,
        });
      }
    } finally {
      mutationInFlightRef.current = false;
      if (mountedRef.current) {
        setSubmittingId(null);
      }
    }
  };

  const filteredRows = useMemo(() => {
    if (!rows) return [];
    return filterPendingJobs(rows, search);
  }, [rows, search]);

  const hasSearch = search.trim().length > 0;
  const totalPendingCount = rows ? rows.length : null;
  const lockedCount = Object.keys(lockedRecords).length;

  return (
    <div className="space-y-6" aria-busy={isBusy || submittingId !== null}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            Job approvals
          </h1>
          <p className="text-sm text-text-muted">
            Review pending job postings before publication. Expired jobs and postings from unverified recruiters remain listed so you can reject them; approval requires a verified recruiter and a non-expired deadline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {totalPendingCount !== null && (
            <span className="text-sm font-mono text-text-muted tabular-nums whitespace-nowrap">
              {totalPendingCount} pending
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadPendingList({ isRefresh: Boolean(rows) })}
            disabled={isBusy || submittingId !== null}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <Link
            to="/admin/recruiter-approvals"
            className="inline-flex items-center h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Recruiter approvals
          </Link>
        </div>
      </div>

      {activeNotice && (
        <div
          role={activeNotice.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            activeNotice.tone === 'error'
              ? 'border-danger/40 bg-danger/5 text-danger'
              : activeNotice.tone === 'warning'
              ? 'border-warning/40 bg-warning/5 text-text-main'
              : 'border-success/40 bg-success/5 text-text-main'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{activeNotice.message}</span>
        </div>
      )}

      {loadError && (
        <section
          role="alert"
          className="bg-surface border border-danger/35 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <p className="font-semibold">{loadError}</p>
              {rows && (
                <p className="text-xs text-text-muted">
                  Showing the previously loaded list below. Pending reviews remain locked if a prior action required refresh.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadPendingList({ isRefresh: Boolean(rows) })}
            disabled={isBusy || submittingId !== null}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {lockedCount > 0 && (
        <div
          role="status"
          className="rounded-xl border border-warning/40 bg-surface px-4 py-3 text-xs text-text-muted leading-relaxed"
        >
          {lockedCount} pending {lockedCount === 1 ? 'job review is' : 'job reviews are'} locked pending an authoritative refresh. Closing dialogs or changing search text will not clear this lock.
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="pending-jobs-search" className="sr-only">
              Search pending jobs
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="pending-jobs-search"
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, company, location, or skills..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            />
          </div>
          <div className="flex items-center gap-3 text-xs text-text-muted">
            <span className="font-mono tabular-nums whitespace-nowrap">
              Showing {filteredRows.length} of {rows.length}
            </span>
            {hasSearch && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="font-medium text-primary hover:underline whitespace-nowrap cursor-pointer"
              >
                Clear search
              </button>
            )}
          </div>
        </div>
      )}

      {loading && !rows && (
        <div
          role="status"
          aria-live="polite"
          className="bg-surface/95 border border-border rounded-xl p-8 text-sm text-text-muted"
        >
          Loading pending job postings...
        </div>
      )}

      {refreshing && rows && (
        <p role="status" aria-live="polite" className="text-xs text-text-muted">
          Refreshing pending jobs list...
        </p>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-2">
          <h2 className="text-base font-semibold text-text-main">No pending job postings</h2>
          <p className="text-sm text-text-muted">
            There are currently no submitted jobs awaiting administrator review.
          </p>
        </div>
      )}

      {rows && rows.length > 0 && filteredRows.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching pending jobs</h2>
          <p className="text-sm text-text-muted">
            No pending job postings match your current search.
          </p>
          <button
            type="button"
            onClick={() => setSearch('')}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover whitespace-nowrap cursor-pointer"
          >
            Clear search
          </button>
        </div>
      )}

      {filteredRows.length > 0 && (
        <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
          {filteredRows.map((job) => {
            const jobTitle = formatJobDisplayTitle(job.title, job.job_id);
            const blockers = getJobApprovalBlockers(job);
            const canApprove = blockers.length === 0;
            const canReject = canRejectPendingJob(job);
            const locked = lockedRecords[job.job_id];
            const rowBusy = submittingId !== null;
            const skills = parseJobSkillsList(job.required_skills);
            const previewDesc =
              job.description && job.description.length > 220
                ? `${job.description.slice(0, 220)}…`
                : job.description;

            return (
              <article
                key={job.job_id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-start justify-between gap-5"
              >
                <div className="space-y-2.5 min-w-0 flex-1 max-w-3xl">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <h2 className="text-base font-semibold text-text-main break-words">
                        {jobTitle}
                      </h2>
                      <span className="text-xs font-mono text-text-muted">Job #{job.job_id}</span>
                    </div>
                    <p className="text-xs text-text-muted break-words">
                      <span className="font-medium text-text-main">
                        {job.company ?? 'Recruiter profile missing'}
                      </span>
                      {job.company_email ? ` · ${job.company_email}` : ''}
                    </p>
                  </div>

                  <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-text-muted">
                    <div>
                      <dt className="inline">Job status: </dt>
                      <dd className="inline">
                        <StatusLabel status="Pending" />
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">Recruiter verification: </dt>
                      <dd className="inline">
                        <StatusLabel status={job.recruiter_verification_label} />
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">Location: </dt>
                      <dd className="inline text-text-main">{job.location ?? 'Not provided'}</dd>
                    </div>
                    <div>
                      <dt className="inline">Type: </dt>
                      <dd className="inline text-text-main">{job.job_type ?? 'Not provided'}</dd>
                    </div>
                    <div>
                      <dt className="inline">Salary: </dt>
                      <dd className="inline text-text-main">{job.salary ?? 'Not provided'}</dd>
                    </div>
                    <div>
                      <dt className="inline">Experience: </dt>
                      <dd className="inline text-text-main">
                        {job.experience_required ?? 'Not provided'}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">Deadline: </dt>
                      <dd className="inline font-mono text-text-main">
                        {formatJobDeadlineLabel(job.deadline_state)}
                      </dd>
                    </div>
                    <div>
                      <dt className="inline">Created: </dt>
                      <dd className="inline text-text-main">
                        {formatJobCreatedAt(job.created_at)}
                      </dd>
                    </div>
                  </dl>

                  {skills.length > 0 && (
                    <p className="text-xs text-text-muted break-words">
                      Skills: <span className="text-text-main">{skills.join(', ')}</span>
                    </p>
                  )}

                  {previewDesc && (
                    <p className="text-sm text-text-muted leading-relaxed whitespace-pre-wrap break-words">
                      {previewDesc}
                    </p>
                  )}

                  {blockers.length > 0 && (
                    <p className="text-xs text-danger">
                      Approval blocked: {blockers.join(' ')}
                    </p>
                  )}

                  {locked && (
                    <p className="text-xs text-warning">Locked: {locked.message}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => openDialog(job, 'details', e.currentTarget)}
                    disabled={Boolean(locked) || rowBusy}
                    className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Details</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => openDialog(job, 'reject', e.currentTarget)}
                    disabled={!canReject || Boolean(locked) || rowBusy}
                    className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-danger hover:bg-danger/10 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => openDialog(job, 'approve', e.currentTarget)}
                    disabled={!canApprove || Boolean(locked) || rowBusy}
                    className="h-9 px-3.5 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Approve</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Pending review queues do not record rejection reasons, audit log entries, email notifications, or separate submission timestamps beyond job creation time. Cross-tab conflicts and A→B→A reversions remain constrained by the content-derived revision token without a database version column.
      </p>

      {activeDialog && (
        <AdminJobReviewDialog
          job={activeDialog.job}
          mode={activeDialog.mode}
          submitting={submittingId === activeDialog.job.job_id}
          errorMessage={activeDialog.errorMessage}
          openerRef={openerRef}
          fallbackFocusRef={headingRef}
          onClose={closeDialog}
          onSelectAction={(action) =>
            setDialog((prev) =>
              prev && prev.sessionKey === sessionKey
                ? { ...prev, mode: action, errorMessage: null }
                : prev
            )
          }
          onConfirm={(action) => void handleConfirmDecision(action)}
        />
      )}
    </div>
  );
}

export default LiveJobApprovals;

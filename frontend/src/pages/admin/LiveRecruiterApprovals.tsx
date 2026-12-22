import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Check, Eye, RefreshCw, Search, X } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { StatusLabel } from '../../components/applicant/StatusBadge';
import { AdminRecruiterReviewDialog } from '../../components/admin/AdminRecruiterReviewDialog';
import {
  canReviewPendingRecruiter,
  filterPendingRecruiters,
  formatRecruiterDisplayName,
  type AdminPendingRecruiter,
  type AdminRecruiterAction,
} from '../../types/admin';
import {
  fetchPendingRecruiters,
  formatAdminDirectoryApiError,
  formatRecruiterMutationError,
  isAdminRequestAborted,
  submitRecruiterReviewDecision,
} from '../../services/adminService';

interface LockedRecordState {
  kind: 'conflict' | 'uncertain' | 'succeeded_refresh_failed' | 'stale_refresh_failed';
  message: string;
}

interface DialogState {
  sessionKey: string;
  recruiter: AdminPendingRecruiter;
  mode: 'details' | AdminRecruiterAction;
  errorMessage: string | null;
}

interface NoticeBanner {
  sessionKey: string;
  tone: 'success' | 'warning' | 'error';
  message: string;
}

export function LiveRecruiterApprovals() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    rows: AdminPendingRecruiter[];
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

  const lockRecord = useCallback((recruiterId: number, state: LockedRecordState) => {
    const activeKey = sessionKeyRef.current;
    setLockedState((prev) => ({
      sessionKey: activeKey,
      records: {
        ...(prev.sessionKey === activeKey ? prev.records : {}),
        [recruiterId]: state,
      },
    }));
  }, []);

  const loadPendingList = useCallback(
    async (options?: {
      isRefresh?: boolean;
      unlockIds?: number[];
      preserveNotice?: boolean;
    }): Promise<AdminPendingRecruiter[] | null> => {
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
        const result = await fetchPendingRecruiters(controller.signal);
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return null;
        }
        setSnapshot({ sessionKey: activeKey, rows: result });
        setErrorState(null);
        // Authoritative refresh succeeded: unlock stale/uncertain locks so admin sees current state
        // and must open a fresh explicit review for any record still pending.
        setLockedState((prev) => {
          if (prev.sessionKey !== activeKey) {
            return { sessionKey: activeKey, records: {} };
          }
          if (!options?.unlockIds) {
            return { sessionKey: activeKey, records: {} };
          }
          const next = { ...prev.records };
          for (const id of options.unlockIds) {
            delete next[id];
          }
          return { sessionKey: activeKey, records: next };
        });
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
        const mapped = formatAdminDirectoryApiError(err, 'pending recruiter reviews');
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

    fetchPendingRecruiters(controller.signal)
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
        const mapped = formatAdminDirectoryApiError(err, 'pending recruiter reviews');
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
    recruiter: AdminPendingRecruiter,
    mode: 'details' | AdminRecruiterAction,
    trigger: HTMLElement | null
  ) => {
    if (mutationInFlightRef.current || lockedRecords[recruiter.recruiter_id]) {
      return;
    }
    openerRef.current = trigger;
    // Capture the exact snapshot at dialog-open time; never mutate its revision while open.
    setDialog({
      sessionKey: sessionKeyRef.current,
      recruiter: { ...recruiter },
      mode,
      errorMessage: null,
    });
  };

  const closeDialog = useCallback(() => {
    if (mutationInFlightRef.current) return;
    setDialog(null);
  }, []);

  const handleConfirmDecision = async (action: AdminRecruiterAction) => {
    if (mutationInFlightRef.current) return;
    const currentDialog = activeDialog;
    if (!currentDialog) return;

    const target = currentDialog.recruiter;
    const activeKey = sessionKeyRef.current;

    if (!canReviewPendingRecruiter(target)) {
      setDialog((prev) =>
        prev && prev.sessionKey === activeKey
          ? {
              ...prev,
              errorMessage:
                'A valid review revision is unavailable. Close this dialog and refresh the pending list.',
            }
          : prev
      );
      return;
    }

    mutationInFlightRef.current = true;
    setSubmittingId(target.recruiter_id);
    setNotice(null);

    try {
      const result = await submitRecruiterReviewDecision({
        recruiterId: target.recruiter_id,
        action,
        reviewRevision: target.review_revision,
      });

      if (!mountedRef.current || sessionKeyRef.current !== activeKey) {
        return;
      }

      const displayName = formatRecruiterDisplayName(target.company, target.recruiter_id);
      const formattedMessage = /[.!?]$/.test(result.message)
        ? result.message
        : `${result.message}.`;
      setDialog(null);

      // Keep record locked until authoritative refresh confirms removal from pending list.
      lockRecord(target.recruiter_id, {
        kind: 'succeeded_refresh_failed',
        message: 'Decision recorded on the server; refreshing pending list...',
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
          message: `${displayName}: ${formattedMessage} No email or in-app notification is sent by this endpoint.`,
        });
      } else {
        lockRecord(target.recruiter_id, {
          kind: 'succeeded_refresh_failed',
          message:
            'Decision was recorded on the server, but the updated pending list could not be loaded. Refresh before taking further action.',
        });
        setNotice({
          sessionKey: activeKey,
          tone: 'warning',
          message: `${displayName}: ${formattedMessage} However, the updated pending list could not be refreshed. Use Refresh to verify the latest queue.`,
        });
      }
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) {
        return;
      }

      const mapped = formatRecruiterMutationError(err, action);
      const displayName = formatRecruiterDisplayName(target.company, target.recruiter_id);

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

      // Close stale dialog and lock record before attempting authoritative refresh.
      setDialog(null);
      const lockKind: LockedRecordState['kind'] =
        mapped.kind === 'conflict' ? 'conflict' : 'uncertain';

      if (mapped.lockRecord) {
        lockRecord(target.recruiter_id, {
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
          const stillPending = refreshed.some((r) => r.recruiter_id === target.recruiter_id);
          if (mapped.kind === 'conflict') {
            setNotice({
              sessionKey: activeKey,
              tone: 'warning',
              message: stillPending
                ? `${displayName}: ${mapped.message} The refreshed pending record is shown below and requires a new review before deciding.`
                : `${displayName}: ${mapped.message} This profile is no longer pending according to the refreshed list.`,
            });
          } else {
            setNotice({
              sessionKey: activeKey,
              tone: 'warning',
              message: stillPending
                ? `${displayName}: ${mapped.message} After refreshing, the profile still appears pending. Review carefully before submitting again.`
                : `${displayName}: ${mapped.message} After refreshing, this profile is no longer in the pending queue.`,
            });
          }
        } else {
          // Failed refresh MUST keep the affected review locked.
          lockRecord(target.recruiter_id, {
            kind: mapped.kind === 'conflict' ? 'stale_refresh_failed' : 'uncertain',
            message:
              'Authoritative refresh failed. This review remains locked until you successfully refresh the pending list.',
          });
          setNotice({
            sessionKey: activeKey,
            tone: 'error',
            message: `${displayName}: ${mapped.message} Automatic refresh also failed, so this review remains locked until you refresh.`,
          });
        }
      } else {
        setNotice({
          sessionKey: activeKey,
          tone: 'error',
          message: `${displayName}: ${mapped.message}`,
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
    return filterPendingRecruiters(rows, search);
  }, [rows, search]);

  const hasSearch = search.trim().length > 0;
  const totalPendingCount = rows ? rows.length : null;
  const lockedCount = Object.keys(lockedRecords).length;

  return (
    <div className="space-y-6" aria-busy={isBusy || submittingId !== null}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Recruiter approvals
          </h1>
          <p className="text-sm text-text-muted">
            Review pending recruiter profiles before allowing job submissions for administrator review. Approval does not independently verify company ownership.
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
            to="/admin/current-recruiters"
            className="inline-flex items-center h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Verified directory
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
          {lockedCount} pending {lockedCount === 1 ? 'review is' : 'reviews are'} locked pending an authoritative refresh. Closing dialogs or changing search text will not clear this lock.
        </div>
      )}

      {rows && rows.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="pending-recruiters-search" className="sr-only">
              Search pending recruiters
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="pending-recruiters-search"
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search company, email, account, or size..."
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
          Loading pending recruiter reviews...
        </div>
      )}

      {refreshing && rows && (
        <p role="status" aria-live="polite" className="text-xs text-text-muted">
          Refreshing pending recruiter list...
        </p>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-2">
          <h2 className="text-base font-semibold text-text-main">No pending recruiter reviews</h2>
          <p className="text-sm text-text-muted">
            There are currently no recruiter profiles awaiting verification review.
          </p>
        </div>
      )}

      {rows && rows.length > 0 && filteredRows.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching pending reviews</h2>
          <p className="text-sm text-text-muted">
            No pending recruiter profiles match your current search.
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
        <>
          {/* Desktop / tablet table */}
          <div className="hidden md:block bg-surface/95 border border-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                    <th className="py-3 px-5">Company profile</th>
                    <th className="py-3 px-5">Account identity</th>
                    <th className="py-3 px-5">Company size</th>
                    <th className="py-3 px-5">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {filteredRows.map((rec) => {
                    const hasValidRevision = canReviewPendingRecruiter(rec);
                    const locked = lockedRecords[rec.recruiter_id];
                    const rowBusy = submittingId !== null;
                    const disabled = !hasValidRevision || Boolean(locked) || rowBusy;
                    const displayName = formatRecruiterDisplayName(rec.company, rec.recruiter_id);

                    return (
                      <tr key={rec.recruiter_id} className="hover:bg-surface-hover/40 transition-colors align-top">
                        <td className="py-4 px-5 max-w-[260px]">
                          <div className="font-semibold text-text-main break-words">
                            {displayName}
                          </div>
                          <div className="text-xs text-text-muted mt-0.5 break-all">
                            {rec.company_email ?? 'Company email not provided'}
                          </div>
                          <div className="text-[11px] font-mono text-text-muted mt-1">
                            Profile #{rec.recruiter_id}
                          </div>
                          {!hasValidRevision && (
                            <p className="text-xs text-warning mt-1.5">
                              Review revision unavailable — refresh to retry.
                            </p>
                          )}
                          {locked && (
                            <p className="text-xs text-warning mt-1.5">
                              Locked: {locked.message}
                            </p>
                          )}
                        </td>
                        <td className="py-4 px-5 max-w-[240px]">
                          <div className="text-text-main break-words">
                            {rec.name ?? 'Unavailable'}
                          </div>
                          <div className="text-xs text-text-muted mt-0.5 break-all">
                            {rec.email ?? 'Account record missing'}
                          </div>
                        </td>
                        <td className="py-4 px-5 text-text-muted break-words">
                          {rec.company_size ?? 'Not provided'}
                        </td>
                        <td className="py-4 px-5">
                          <StatusLabel status="Pending" />
                        </td>
                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-2 flex-nowrap">
                            <button
                              type="button"
                              onClick={(e) => openDialog(rec, 'details', e.currentTarget)}
                              disabled={Boolean(locked) || rowBusy}
                              className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Details</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => openDialog(rec, 'reject', e.currentTarget)}
                              disabled={disabled}
                              className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-danger hover:bg-danger/10 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => openDialog(rec, 'approve', e.currentTarget)}
                              disabled={disabled}
                              className="h-8 px-3 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Approve</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile stacked layout — retains full review context without clipping */}
          <div className="md:hidden space-y-3">
            {filteredRows.map((rec) => {
              const hasValidRevision = canReviewPendingRecruiter(rec);
              const locked = lockedRecords[rec.recruiter_id];
              const rowBusy = submittingId !== null;
              const disabled = !hasValidRevision || Boolean(locked) || rowBusy;
              const displayName = formatRecruiterDisplayName(rec.company, rec.recruiter_id);

              return (
                <article
                  key={rec.recruiter_id}
                  className="bg-surface/95 border border-border rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="font-semibold text-text-main break-words">{displayName}</h2>
                      <p className="text-xs text-text-muted break-all">
                        {rec.company_email ?? 'Company email not provided'}
                      </p>
                    </div>
                    <StatusLabel status="Pending" />
                  </div>

                  <dl className="grid grid-cols-1 gap-1.5 text-xs border-t border-border pt-3">
                    <div>
                      <dt className="text-text-muted inline">Account: </dt>
                      <dd className="text-text-main inline break-words">
                        {rec.name ?? 'Unavailable'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted inline">Account email: </dt>
                      <dd className="text-text-main inline break-all">
                        {rec.email ?? 'Account record missing'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted inline">Company size: </dt>
                      <dd className="text-text-main inline">
                        {rec.company_size ?? 'Not provided'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted inline">Profile ID: </dt>
                      <dd className="text-text-main font-mono inline">#{rec.recruiter_id}</dd>
                    </div>
                  </dl>

                  {!hasValidRevision && (
                    <p className="text-xs text-warning">
                      Review revision unavailable — refresh to retry.
                    </p>
                  )}
                  {locked && (
                    <p className="text-xs text-warning">Locked: {locked.message}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={(e) => openDialog(rec, 'details', e.currentTarget)}
                      disabled={Boolean(locked) || rowBusy}
                      className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Details</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openDialog(rec, 'reject', e.currentTarget)}
                      disabled={disabled}
                      className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-danger hover:bg-danger/10 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openDialog(rec, 'approve', e.currentTarget)}
                      disabled={disabled}
                      className="h-9 px-3 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Approve</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Pending submission timestamps, verification documents, and administrator review notes are not stored by the current backend API. Cross-tab conflicts and A→B→A content reversions are constrained by the current content-derived revision token without a database version column.
      </p>

      {activeDialog && (
        <AdminRecruiterReviewDialog
          recruiter={activeDialog.recruiter}
          mode={activeDialog.mode}
          submitting={submittingId === activeDialog.recruiter.recruiter_id}
          errorMessage={activeDialog.errorMessage}
          openerRef={openerRef}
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

export default LiveRecruiterApprovals;

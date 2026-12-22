import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { StatusLabel } from '../../components/applicant/StatusBadge';
import {
  filterCurrentRecruiters,
  formatRecruiterDisplayName,
  getAvailableDirectoryStatuses,
  type AdminCurrentRecruiter,
  type RecruiterVerificationCategory,
} from '../../types/admin';
import {
  fetchCurrentRecruiters,
  formatAdminDirectoryApiError,
  isAdminRequestAborted,
} from '../../services/adminService';

export function LiveCurrentRecruiters() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    rows: AdminCurrentRecruiter[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorState, setErrorState] = useState<{
    sessionKey: string;
    message: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | RecruiterVerificationCategory>('All');

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);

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

  const loadDirectory = useCallback(async (isRefresh: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeKey = sessionKeyRef.current;

    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setErrorState(null);

    try {
      const result = await fetchCurrentRecruiters(controller.signal);
      if (
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeKey
      ) {
        return;
      }
      setSnapshot({ sessionKey: activeKey, rows: result });
      setErrorState(null);
    } catch (err) {
      if (
        isAdminRequestAborted(err) ||
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeKey
      ) {
        return;
      }
      const mapped = formatAdminDirectoryApiError(err, 'verified recruiter directory');
      if (mapped.kind === 'invalid') {
        setSnapshot(null);
      }
      setErrorState({ sessionKey: activeKey, message: mapped.message });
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
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeKey = sessionKeyRef.current;

    fetchCurrentRecruiters(controller.signal)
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
        const mapped = formatAdminDirectoryApiError(err, 'verified recruiter directory');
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

  const rows = useMemo(
    () => (snapshot?.sessionKey === sessionKey ? snapshot.rows : null),
    [snapshot, sessionKey]
  );
  const loadError = errorState?.sessionKey === sessionKey ? errorState.message : null;
  const isBusy = loading || refreshing;

  const availableStatuses = useMemo(
    () => getAvailableDirectoryStatuses(rows ?? []),
    [rows]
  );

  const filteredRows = useMemo(() => {
    if (!rows) return [];
    return filterCurrentRecruiters(rows, search, statusFilter);
  }, [rows, search, statusFilter]);

  const hasSearch = search.trim().length > 0;
  const hasStatusFilter = statusFilter !== 'All';
  const hasFilters = hasSearch || hasStatusFilter;

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('All');
  };

  return (
    <div className="space-y-6" aria-busy={isBusy}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Current recruiters
          </h1>
          <p className="text-sm text-text-muted">
            Read-only directory of verified (approved) recruiter profiles. Pending and rejected profiles are excluded by the backend endpoint.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {rows && (
            <span className="text-sm font-mono text-text-muted tabular-nums whitespace-nowrap">
              {rows.length} verified {rows.length === 1 ? 'profile' : 'profiles'}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadDirectory(Boolean(rows))}
            disabled={isBusy}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <Link
            to="/admin/recruiter-approvals"
            className="inline-flex items-center h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            Pending approvals
          </Link>
        </div>
      </div>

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
                  Showing the previously loaded directory snapshot below until refresh succeeds.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadDirectory(Boolean(rows))}
            disabled={isBusy}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {rows && rows.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="current-recruiters-search" className="sr-only">
              Search verified recruiter profiles
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="current-recruiters-search"
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search company, email, account, or size..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            />
          </div>

          <select
            aria-label="Filter recruiter profiles by verification status"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as 'All' | RecruiterVerificationCategory)
            }
            className="w-full sm:w-52 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
          >
            <option value="All">All returned statuses</option>
            {availableStatuses.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-3 text-xs text-text-muted sm:ml-auto">
            <span className="font-mono tabular-nums whitespace-nowrap">
              Showing {filteredRows.length} of {rows.length}
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-medium text-primary hover:underline whitespace-nowrap cursor-pointer"
              >
                Reset filters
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
          Loading verified recruiter profiles...
        </div>
      )}

      {refreshing && rows && (
        <p role="status" aria-live="polite" className="text-xs text-text-muted">
          Refreshing recruiter directory...
        </p>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-2">
          <h2 className="text-base font-semibold text-text-main">No verified recruiter profiles</h2>
          <p className="text-sm text-text-muted">
            No recruiter profiles currently have verified (approved) status.
          </p>
        </div>
      )}

      {rows && rows.length > 0 && filteredRows.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">
            {hasStatusFilter && !hasSearch
              ? 'No profiles match this status filter'
              : 'No matching recruiter profiles'}
          </h2>
          <p className="text-sm text-text-muted">
            {hasStatusFilter && !hasSearch
              ? `No returned profiles currently have "${statusFilter}" status.`
              : 'Adjust or reset your search and status filters to view verified recruiter profiles.'}
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover whitespace-nowrap cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      )}

      {filteredRows.length > 0 && (
        <>
          <div className="hidden md:block bg-surface/95 border border-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                    <th className="py-3 px-5">Company profile</th>
                    <th className="py-3 px-5">Account identity</th>
                    <th className="py-3 px-5">Company size</th>
                    <th className="py-3 px-5">Verification status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {filteredRows.map((rec) => {
                    const displayName = formatRecruiterDisplayName(rec.company, rec.recruiter_id);
                    return (
                      <tr key={rec.recruiter_id} className="hover:bg-surface-hover/40 transition-colors align-top">
                        <td className="py-4 px-5 max-w-[280px]">
                          <div className="font-semibold text-text-main break-words">
                            {displayName}
                          </div>
                          <div className="text-xs text-text-muted mt-0.5 break-all">
                            {rec.company_email ?? 'Company email not provided'}
                          </div>
                          <div className="text-[11px] font-mono text-text-muted mt-1">
                            Profile #{rec.recruiter_id}
                          </div>
                        </td>
                        <td className="py-4 px-5 max-w-[260px]">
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
                          <StatusLabel status={rec.verification_label} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-3">
            {filteredRows.map((rec) => {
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
                    <StatusLabel status={rec.verification_label} />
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
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Profiles shown here represent individual recruiter records with verified status, not necessarily unique legal companies. Job counts, hire counts, account creation dates, and suspension or revocation controls are not supported by this backend endpoint.
      </p>
    </div>
  );
}

export default LiveCurrentRecruiters;

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import {
  computeAdminUserDirectorySummary,
  filterAdminUsers,
  formatAccountCreatedAt,
  formatAdminCount,
  formatEmailVerificationLabel,
  getAvailableUserRoleFilters,
  type AdminEmailVerificationFilter,
  type AdminUserDirectoryRecord,
  type AdminUserRoleCategory,
} from '../../types/admin';
import {
  fetchAdminUsers,
  formatAdminDirectoryApiError,
  isAdminRequestAborted,
} from '../../services/adminService';

const ROLE_FILTER_LABELS: Record<AdminUserRoleCategory, string> = {
  applicant: 'Applicant',
  recruiter: 'Recruiter',
  superadmin: 'Superadmin',
  other: 'Other / unrecognized',
};

export function LiveUsersManagement() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    rows: AdminUserDirectoryRecord[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorState, setErrorState] = useState<{
    sessionKey: string;
    message: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | AdminUserRoleCategory>('all');
  const [verificationFilter, setVerificationFilter] =
    useState<AdminEmailVerificationFilter>('all');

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

  const loadUsers = useCallback(async (isRefresh: boolean) => {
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
      const result = await fetchAdminUsers(controller.signal);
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
      const mapped = formatAdminDirectoryApiError(err, 'user account directory');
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

    fetchAdminUsers(controller.signal)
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
        const mapped = formatAdminDirectoryApiError(err, 'user account directory');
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

  const summary = useMemo(
    () => (rows ? computeAdminUserDirectorySummary(rows) : null),
    [rows]
  );

  const availableRoleFilters = useMemo(
    () => getAvailableUserRoleFilters(rows ?? []),
    [rows]
  );

  const filteredRows = useMemo(() => {
    if (!rows) return [];
    return filterAdminUsers(rows, search, roleFilter, verificationFilter);
  }, [rows, search, roleFilter, verificationFilter]);

  const hasSearch = search.trim().length > 0;
  const hasRoleFilter = roleFilter !== 'all';
  const hasVerificationFilter = verificationFilter !== 'all';
  const hasFilters = hasSearch || hasRoleFilter || hasVerificationFilter;

  const resetFilters = () => {
    setSearch('');
    setRoleFilter('all');
    setVerificationFilter('all');
  };

  const getEmptyFilteredCopy = (): { title: string; body: string } => {
    if (hasRoleFilter && !hasSearch && !hasVerificationFilter) {
      return {
        title: 'No accounts match this role filter',
        body: `No returned user accounts have the "${ROLE_FILTER_LABELS[roleFilter]}" role.`,
      };
    }
    if (hasVerificationFilter && !hasSearch && !hasRoleFilter) {
      return {
        title: 'No accounts match this verification filter',
        body: 'No returned user accounts match the selected email verification status.',
      };
    }
    if (hasSearch && !hasRoleFilter && !hasVerificationFilter) {
      return {
        title: 'No matching user accounts',
        body: 'No returned user accounts match your current search query.',
      };
    }
    return {
      title: 'No accounts match the selected filters',
      body: 'Adjust or reset your search, role, and email verification filters to view returned accounts.',
    };
  };

  const emptyFiltered = getEmptyFilteredCopy();

  return (
    <div className="space-y-6" aria-busy={isBusy}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Users management
          </h1>
          <p className="text-sm text-text-muted">
            Read-only directory of existing non-superadmin user accounts ordered by user ID. Superadmin accounts are excluded by the backend endpoint, so counts below do not represent total platform accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadUsers(Boolean(rows))}
          disabled={isBusy}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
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
            onClick={() => void loadUsers(Boolean(rows))}
            disabled={isBusy}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {summary && (
        <section
          aria-label="Returned directory summary"
          className="bg-surface/95 border border-border rounded-xl px-5 py-4"
        >
          <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-text-muted">Returned accounts</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.returned_total)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Applicants</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.applicants)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Recruiters</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.recruiters)}
              </dd>
            </div>
            {summary.other_roles > 0 && (
              <div>
                <dt className="text-xs text-text-muted">Other / unrecognized</dt>
                <dd className="font-mono font-semibold text-text-main tabular-nums">
                  {formatAdminCount(summary.other_roles)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-text-muted">Email verified</dt>
              <dd className="font-mono font-semibold text-success tabular-nums">
                {formatAdminCount(summary.email_verified)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Email not verified</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.email_unverified)}
              </dd>
            </div>
            {summary.email_verification_unavailable > 0 && (
              <div>
                <dt className="text-xs text-text-muted">Verification unavailable</dt>
                <dd className="font-mono font-semibold text-text-muted tabular-nums">
                  {formatAdminCount(summary.email_verification_unavailable)}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {rows && rows.length > 0 && (
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 max-w-md">
            <label htmlFor="users-directory-search" className="sr-only">
              Search returned user accounts
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="users-directory-search"
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name, email, or user ID..."
              className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 min-w-0">
            <div className="relative w-full sm:w-48 min-w-0">
              <label htmlFor="users-role-filter" className="sr-only">
                Filter user accounts by role
              </label>
              <select
                id="users-role-filter"
                name="roleFilter"
                value={roleFilter}
                onChange={(event) =>
                  setRoleFilter(event.target.value as 'all' | AdminUserRoleCategory)
                }
                className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
              >
                <option value="all">All returned roles</option>
                {availableRoleFilters.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_FILTER_LABELS[role]}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>

            <div className="relative w-full sm:w-56 min-w-0">
              <label htmlFor="users-verification-filter" className="sr-only">
                Filter user accounts by email verification status
              </label>
              <select
                id="users-verification-filter"
                name="verificationFilter"
                value={verificationFilter}
                onChange={(event) =>
                  setVerificationFilter(event.target.value as AdminEmailVerificationFilter)
                }
                className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
              >
                <option value="all">All verification states</option>
                <option value="verified">Email verified</option>
                <option value="unverified">Email not verified</option>
                <option value="unavailable">Verification unavailable</option>
              </select>
              <ChevronDown
                className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-text-muted lg:ml-auto">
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
          Loading user account directory...
        </div>
      )}

      {refreshing && rows && (
        <p role="status" aria-live="polite" className="text-xs text-text-muted">
          Refreshing user account directory...
        </p>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-2">
          <h2 className="text-base font-semibold text-text-main">No user accounts returned</h2>
          <p className="text-sm text-text-muted">
            No non-superadmin user accounts currently exist in the database.
          </p>
        </div>
      )}

      {rows && rows.length > 0 && filteredRows.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">{emptyFiltered.title}</h2>
          <p className="text-sm text-text-muted">{emptyFiltered.body}</p>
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
                    <th className="py-3 px-5">User ID</th>
                    <th className="py-3 px-5">Account</th>
                    <th className="py-3 px-5">Role</th>
                    <th className="py-3 px-5">Email verification</th>
                    <th className="py-3 px-5">Account created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {filteredRows.map((account) => (
                    <tr
                      key={account.user_id}
                      className="hover:bg-surface-hover/40 transition-colors align-top"
                    >
                      <td className="py-3.5 px-5 font-mono text-xs text-text-muted whitespace-nowrap tabular-nums">
                        #{account.user_id}
                      </td>
                      <td className="py-3.5 px-5 max-w-[300px]">
                        <div className="font-medium text-text-main break-words">
                          {account.name ?? 'Name unavailable'}
                        </div>
                        <div className="text-xs text-text-muted mt-0.5 break-all">
                          {account.email ?? 'Email unavailable'}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-text-main break-words">
                        {account.role_label}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            account.email_verified === true
                              ? 'text-success'
                              : 'text-text-muted'
                          }`}
                        >
                          {formatEmailVerificationLabel(account.email_verified)}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-xs text-text-muted whitespace-nowrap">
                        {formatAccountCreatedAt(account.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-3">
            {filteredRows.map((account) => (
              <article
                key={account.user_id}
                className="bg-surface/95 border border-border rounded-xl p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <h2 className="font-medium text-text-main break-words">
                      {account.name ?? 'Name unavailable'}
                    </h2>
                    <p className="text-xs text-text-muted break-all">
                      {account.email ?? 'Email unavailable'}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-text-muted shrink-0 tabular-nums">
                    #{account.user_id}
                  </span>
                </div>

                <dl className="grid grid-cols-1 gap-1 text-xs border-t border-border pt-2.5">
                  <div>
                    <dt className="text-text-muted inline">Role: </dt>
                    <dd className="text-text-main inline">{account.role_label}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted inline">Email verification: </dt>
                    <dd
                      className={`inline font-medium ${
                        account.email_verified === true ? 'text-success' : 'text-text-muted'
                      }`}
                    >
                      {formatEmailVerificationLabel(account.email_verified)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-muted inline">Account created: </dt>
                    <dd className="text-text-main inline">
                      {formatAccountCreatedAt(account.created_at)}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Account activation, suspension, deletion, role editing, password reset, and verification email actions are not supported by the current backend. The legacy hardcoded status field returned by the API is omitted because the users table tracks no activation state. Email verification does not indicate recruiter company verification, identity verification, or account trustworthiness. Creation timestamps reflect stored database values without inferred timezones and do not indicate last login or recent activity.
      </p>
    </div>
  );
}

export default LiveUsersManagement;

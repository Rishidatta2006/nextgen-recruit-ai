import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, AlertCircle, Info } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { AdminDistributionBars } from '../../components/admin/AdminDistributionBars';
import {
  ADMIN_ANALYTICS_METRIC_NOTES,
  formatAdminCount,
  getAdminApplicationStageDistribution,
  getAdminJobDistribution,
  getAdminRoleDistribution,
  isAdminAnalyticsAllZero,
  type AdminAnalyticsData,
} from '../../types/admin';
import {
  fetchAdminAnalytics,
  formatAdminApiError,
  isAdminRequestAborted,
} from '../../services/adminService';

interface AdminErrorState {
  message: string;
  kind: 'auth' | 'network' | 'invalid' | 'inconsistent' | 'server' | 'generic';
  issues?: string[];
}

export function LiveAdminAnalytics() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    data: AdminAnalyticsData;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorState, setErrorState] = useState<{
    sessionKey: string;
    error: AdminErrorState;
  } | null>(null);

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

  const loadAnalytics = useCallback(async (isRefresh: boolean) => {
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
      const result = await fetchAdminAnalytics(controller.signal);
      if (
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeKey
      ) {
        return;
      }
      setSnapshot({ sessionKey: activeKey, data: result });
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
      const mapped = formatAdminApiError(err);
      if (mapped.kind === 'invalid' || mapped.kind === 'inconsistent') {
        setSnapshot(null);
      }
      setErrorState({
        sessionKey: activeKey,
        error: {
          message: mapped.message,
          kind: mapped.kind,
          issues: mapped.issues,
        },
      });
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

    fetchAdminAnalytics(controller.signal)
      .then((result) => {
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return;
        }
        setSnapshot({ sessionKey: activeKey, data: result });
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
        const mapped = formatAdminApiError(err);
        if (mapped.kind === 'invalid' || mapped.kind === 'inconsistent') {
          setSnapshot(null);
        }
        setErrorState({
          sessionKey: activeKey,
          error: {
            message: mapped.message,
            kind: mapped.kind,
            issues: mapped.issues,
          },
        });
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

  const data = snapshot?.sessionKey === sessionKey ? snapshot.data : null;
  const error = errorState?.sessionKey === sessionKey ? errorState.error : null;
  const isBusy = loading || refreshing;

  return (
    <div className="space-y-6" aria-busy={isBusy}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Platform analytics
          </h1>
          <p className="text-sm text-text-muted">
            Current aggregate totals from the database. Time-series trends and date-range filters are not supported by the current backend.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics(Boolean(data))}
          disabled={isBusy}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {loading && !data && (
        <div
          role="status"
          aria-live="polite"
          className="bg-surface/95 border border-border rounded-xl p-8 text-sm text-text-muted"
        >
          Loading platform analytics...
        </div>
      )}

      {error && (
        <section
          role="alert"
          className="bg-surface border border-danger/35 rounded-xl p-5 space-y-3 text-sm"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 text-danger min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">{error.message}</p>
                {data && (
                  <p className="text-xs text-text-muted">
                    Showing the previously loaded snapshot below until refresh succeeds.
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadAnalytics(Boolean(data))}
              disabled={isBusy}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 w-fit cursor-pointer"
            >
              Retry
            </button>
          </div>
          {error.issues && error.issues.length > 0 && (
            <ul className="list-disc list-inside text-xs text-text-muted space-y-1 pl-6">
              {error.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {data && (
        <div className="space-y-6">
          {refreshing && (
            <p role="status" aria-live="polite" className="text-xs text-text-muted">
              Refreshing analytics; displaying previously verified counts until the update completes.
            </p>
          )}

          {isAdminAnalyticsAllZero(data) && (
            <div
              role="status"
              className="flex items-start gap-2.5 px-4 py-3.5 rounded-xl bg-surface/95 border border-border text-sm text-text-muted"
            >
              <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>All aggregate platform counts are currently zero.</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <AdminDistributionBars
              title="Platform account distribution"
              subtitle={`${ADMIN_ANALYTICS_METRIC_NOTES.totalApplicants} ${ADMIN_ANALYTICS_METRIC_NOTES.totalRecruiters}`}
              total={data.total_users}
              totalLabel="user accounts"
              entries={getAdminRoleDistribution(data)}
              emptyMessage="No user accounts exist yet."
            />

            <AdminDistributionBars
              title="Job status distribution"
              subtitle={ADMIN_ANALYTICS_METRIC_NOTES.totalJobs}
              total={data.total_jobs}
              totalLabel="job records"
              entries={getAdminJobDistribution(data)}
              emptyMessage="No job records exist yet."
            />
          </div>

          <AdminDistributionBars
            title="Application outcomes"
            subtitle="Mutually exclusive canonical outcome per application record (not unique individuals)."
            total={data.total_applications}
            totalLabel="application records"
            entries={getAdminApplicationStageDistribution(data)}
            emptyMessage="No application records exist yet."
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section
              aria-label="Interview activity"
              className="bg-surface/95 border border-border rounded-xl p-6 space-y-4"
            >
              <div className="space-y-0.5">
                <h2 className="text-base font-semibold text-text-main">Interview activity</h2>
                <p className="text-xs text-text-muted leading-relaxed">
                  Historical records and active schedules overlap conceptually and are reported separately.
                </p>
              </div>
              <dl className="divide-y divide-border text-sm">
                <div className="py-3 flex items-baseline justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <dt className="font-medium text-text-main">Historical interview records</dt>
                    <dd className="text-xs text-text-muted leading-relaxed">
                      {ADMIN_ANALYTICS_METRIC_NOTES.totalInterviews}
                    </dd>
                  </div>
                  <dd className="text-xl font-bold font-mono text-text-main tabular-nums shrink-0">
                    {formatAdminCount(data.total_interviews)}
                  </dd>
                </div>
                <div className="py-3 flex items-baseline justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <dt className="font-medium text-text-main">Active scheduled interviews</dt>
                    <dd className="text-xs text-text-muted leading-relaxed">
                      {ADMIN_ANALYTICS_METRIC_NOTES.activeScheduledInterviews}
                    </dd>
                  </div>
                  <dd className="text-xl font-bold font-mono text-text-main tabular-nums shrink-0">
                    {formatAdminCount(data.active_scheduled_interviews)}
                  </dd>
                </div>
              </dl>
            </section>

            <section
              aria-label="Selected application records"
              className="bg-surface/95 border border-border rounded-xl p-6 space-y-4"
            >
              <div className="space-y-0.5">
                <h2 className="text-base font-semibold text-text-main">
                  Selected application records
                </h2>
                <p className="text-xs text-text-muted leading-relaxed">
                  {ADMIN_ANALYTICS_METRIC_NOTES.selectedApplications}
                </p>
              </div>
              <dl className="divide-y divide-border text-sm">
                <div className="py-3 flex items-baseline justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <dt className="font-medium text-text-main">Selected applications</dt>
                    <dd className="text-xs text-text-muted">
                      Applications whose canonical final outcome is selected.
                    </dd>
                  </div>
                  <dd className="text-xl font-bold font-mono text-success tabular-nums shrink-0">
                    {formatAdminCount(data.selected_applications)}
                  </dd>
                </div>
                <div className="py-3 flex items-baseline justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <dt className="font-medium text-text-main">Pending review queues</dt>
                    <dd className="text-xs text-text-muted">
                      Recruiter verification profiles and pending job postings awaiting action.
                    </dd>
                  </div>
                  <dd className="text-xs font-mono text-text-main tabular-nums text-right shrink-0">
                    <div>{formatAdminCount(data.pending_recruiters)} recruiters</div>
                    <div>{formatAdminCount(data.pending_jobs)} jobs</div>
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

export default LiveAdminAnalytics;

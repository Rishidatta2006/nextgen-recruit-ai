import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Briefcase,
  FileText,
  CheckSquare,
  FileCheck,
  Calendar,
  RefreshCw,
  AlertCircle,
  Info,
} from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { AdminDistributionBars } from '../../components/admin/AdminDistributionBars';
import { AdminDeadlinePanel } from '../../components/admin/AdminDeadlinePanel';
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

export function LiveAdminDashboard() {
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

  const kpis = data
    ? [
        {
          label: 'Total user accounts',
          value: formatAdminCount(data.total_users),
          hint: 'All roles incl. superadmins',
          icon: Users,
        },
        {
          label: 'Total job records',
          value: formatAdminCount(data.total_jobs),
          hint: 'Across all job statuses',
          icon: Briefcase,
        },
        {
          label: 'Total applications',
          value: formatAdminCount(data.total_applications),
          hint: 'Records, not unique people',
          icon: FileText,
        },
        {
          label: 'Pending recruiter reviews',
          value: formatAdminCount(data.pending_recruiters),
          hint: 'Awaiting verification',
          icon: CheckSquare,
        },
        {
          label: 'Pending job reviews',
          value: formatAdminCount(data.pending_jobs),
          hint: 'Awaiting moderation',
          icon: FileCheck,
        },
        {
          label: 'Active scheduled interviews',
          value: formatAdminCount(data.active_scheduled_interviews),
          hint: 'Latest scheduled, undecided',
          icon: Calendar,
        },
      ]
    : [];

  return (
    <div className="space-y-8" aria-busy={isBusy}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Platform overview
          </h1>
          <p className="text-sm text-text-muted">
            Aggregate account, job, application, and pending review counts from the live database.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void loadAnalytics(Boolean(data))}
            disabled={isBusy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <Link
            to="/admin/analytics"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            View analytics
          </Link>
        </div>
      </div>

      {loading && !data && (
        <div
          role="status"
          aria-live="polite"
          className="bg-surface/95 border border-border rounded-xl p-8 text-sm text-text-muted"
        >
          Loading platform overview...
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
                    Showing the previously loaded snapshot below. Values may be outdated until refresh succeeds.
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
        <>
          {refreshing && (
            <p role="status" aria-live="polite" className="text-xs text-text-muted">
              Refreshing platform counts; displaying previously verified values until the update completes.
            </p>
          )}

          {isAdminAnalyticsAllZero(data) && (
            <div
              role="status"
              className="flex items-start gap-2.5 px-4 py-3.5 rounded-xl bg-surface/95 border border-border text-sm text-text-muted"
            >
              <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                The platform currently has zero recorded users, jobs, applications, and interviews.
              </span>
            </div>
          )}

          <section aria-label="Platform key metrics">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {kpis.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="bg-surface/95 border border-border rounded-xl p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-medium text-text-muted">
                      <span>{item.label}</span>
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    </div>
                    <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
                      {item.value}
                    </div>
                    <p className="text-xs text-text-muted">{item.hint}</p>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-6">
              <AdminDistributionBars
                title="User account roles"
                subtitle={ADMIN_ANALYTICS_METRIC_NOTES.totalUsers}
                total={data.total_users}
                totalLabel="user accounts"
                entries={getAdminRoleDistribution(data)}
                emptyMessage="No user accounts are currently recorded."
              />

              <AdminDistributionBars
                title="Job status distribution"
                subtitle={ADMIN_ANALYTICS_METRIC_NOTES.totalJobs}
                total={data.total_jobs}
                totalLabel="job records"
                entries={getAdminJobDistribution(data)}
                emptyMessage="No job records have been submitted yet."
              />

              <AdminDistributionBars
                title="Application outcomes"
                subtitle={`${ADMIN_ANALYTICS_METRIC_NOTES.totalApplications} ${ADMIN_ANALYTICS_METRIC_NOTES.selectedApplications}`}
                total={data.total_applications}
                totalLabel="application records"
                entries={getAdminApplicationStageDistribution(data)}
                emptyMessage="No applications have been submitted yet."
              />
            </div>

            <aside className="lg:col-span-4 space-y-6 h-fit">
              <section
                aria-label="Pending review queues"
                className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden"
              >
                <div className="px-5 py-4">
                  <h2 className="text-base font-semibold text-text-main">Pending queues</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    Pending recruiter and job review queues.
                  </p>
                </div>

                <div className="p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-text-main">Recruiter approvals</h3>
                    <span className="text-sm font-mono font-semibold text-text-main tabular-nums">
                      {formatAdminCount(data.pending_recruiters)}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted leading-relaxed">
                    Company verification profiles currently awaiting administrator review.
                  </p>
                  <Link
                    to="/admin/recruiter-approvals"
                    className="inline-block text-xs font-medium text-primary hover:underline"
                  >
                    Review pending recruiters
                  </Link>
                </div>

                <div className="p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-text-main">Job approvals</h3>
                    <span className="text-sm font-mono font-semibold text-text-main tabular-nums">
                      {formatAdminCount(data.pending_jobs)}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted leading-relaxed">
                    Pending job postings (includes expired or unverified-recruiter postings awaiting review).
                  </p>
                  <Link
                    to="/admin/job-approvals"
                    className="inline-block text-xs font-medium text-primary hover:underline"
                  >
                    Review pending jobs
                  </Link>
                </div>
              </section>

              <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-2.5">
                <h2 className="text-sm font-semibold text-text-main">Metric notes</h2>
                <p className="text-xs text-text-muted leading-relaxed">
                  {ADMIN_ANALYTICS_METRIC_NOTES.activeScheduledInterviews}
                </p>
                <p className="text-xs text-text-muted leading-relaxed">
                  {ADMIN_ANALYTICS_METRIC_NOTES.selectedApplications}
                </p>
              </section>

              <AdminDeadlinePanel />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

export default LiveAdminDashboard;

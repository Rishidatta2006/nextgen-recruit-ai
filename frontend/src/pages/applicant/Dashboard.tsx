import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Clock } from 'lucide-react';
import {
  getFirstName,
  useApplicantData,
} from '../../context/ApplicantDataContext';
import {
  formatCalendarDate,
  formatTimeRange,
  getRelativeDayLabel,
  getRelativePastLabel,
} from '../../lib/dateFormat';
import {
  ApplicationStatusBadge,
  PreviewNotice,
  StatusLabel,
} from '../../components/applicant/StatusBadge';

export default function Dashboard() {
  const {
    profile,
    profileCompletion,
    jobs,
    applications,
    savedJobIds,
    appliedJobIds,
    scheduledInterviews,
  } = useApplicantData();

  const metrics = useMemo(() => {
    const activeCount = applications.filter(
      (app) => app.status !== 'Rejected' && app.status !== 'Withdrawn'
    ).length;
    const shortlistedCount = applications.filter(
      (app) => app.status === 'Shortlisted'
    ).length;
    const upcomingInterviewCount = scheduledInterviews.filter(
      (item) => item.status === 'upcoming' || item.status === 'available'
    ).length;

    return [
      { label: 'Active applications', value: activeCount },
      { label: 'Shortlisted', value: shortlistedCount },
      { label: 'Scheduled interviews', value: upcomingInterviewCount },
      { label: 'Saved jobs', value: savedJobIds.length },
    ];
  }, [applications, savedJobIds.length, scheduledInterviews]);

  const recentApplications = useMemo(
    () =>
      [...applications]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 4),
    [applications]
  );

  const nextInterview = useMemo(() => {
    const upcoming = scheduledInterviews
      .filter((item) => item.status === 'upcoming' || item.status === 'available')
      .sort(
        (a, b) =>
          new Date(a.scheduledStart).getTime() - new Date(b.scheduledStart).getTime()
      );
    return upcoming[0] ?? null;
  }, [scheduledInterviews]);

  const recentOpenings = useMemo(
    () =>
      [...jobs]
        .sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime())
        .slice(0, 3),
    [jobs]
  );

  const firstName = getFirstName(profile.name);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-text-muted">
            Review your active applications, scheduled interviews, and recently posted openings.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/applicant/applications"
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            View applications
          </Link>
          <Link
            to="/applicant/jobs"
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Browse jobs
          </Link>
        </div>
      </div>

      <PreviewNotice />

      {/* Summary Metrics */}
      <section aria-label="Application summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {metrics.map((metric) => (
          <div
            key={metric.label}
            className="bg-surface/95 border border-border rounded-xl p-5 space-y-1.5"
          >
            <div className="text-xs font-medium text-text-muted">{metric.label}</div>
            <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
              {metric.value}
            </div>
          </div>
        ))}
      </section>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Applications */}
        <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-text-main">Recent applications</h2>
            <Link
              to="/applicant/applications"
              className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
            >
              View all
            </Link>
          </div>
          {recentApplications.length === 0 ? (
            <div className="p-8 text-center space-y-2 flex-1 flex flex-col justify-center">
              <p className="text-sm font-medium text-text-main">No applications yet</p>
              <p className="text-xs text-text-muted">
                Browse open positions to submit your first application.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/60 text-xs font-medium text-text-muted">
                    <th scope="col" className="py-3 px-5">
                      Role
                    </th>
                    <th scope="col" className="py-3 px-5 hidden md:table-cell">
                      Location
                    </th>
                    <th scope="col" className="py-3 px-5">
                      Status
                    </th>
                    <th scope="col" className="py-3 px-5 text-right whitespace-nowrap">
                      Updated
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {recentApplications.map((app) => (
                    <tr key={app.id} className="hover:bg-surface-hover/40 transition-colors">
                      <td className="py-3.5 px-5">
                        <Link
                          to={`/applicant/applications?selected=${encodeURIComponent(app.id)}`}
                          className="font-medium text-text-main hover:text-primary transition-colors block"
                        >
                          {app.role}
                        </Link>
                        <div className="text-xs text-text-muted mt-0.5">{app.company}</div>
                      </td>
                      <td className="py-3.5 px-5 text-text-muted hidden md:table-cell">
                        {app.location}
                      </td>
                      <td className="py-3.5 px-5">
                        <ApplicationStatusBadge status={app.status} />
                      </td>
                      <td className="py-3.5 px-5 text-right text-xs text-text-muted whitespace-nowrap">
                        <time dateTime={app.updatedAt} title={formatCalendarDate(app.updatedAt)}>
                          {getRelativePastLabel(app.updatedAt)}
                        </time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Column */}
        <div className="lg:col-span-4 space-y-6">
          {/* Upcoming Interview */}
          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-text-main">Upcoming interview</h2>
            {nextInterview ? (
              <>
                <div className="space-y-1.5">
                  <div className="text-sm font-semibold text-text-main">{nextInterview.role}</div>
                  <div className="text-xs text-text-muted">
                    {nextInterview.company} — {nextInterview.format}
                  </div>
                  <div className="pt-1.5 space-y-1 text-xs text-text-muted">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {getRelativeDayLabel(nextInterview.scheduledStart)} (
                        {formatCalendarDate(nextInterview.scheduledStart, nextInterview.timeZone)})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums">
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {formatTimeRange(
                          nextInterview.scheduledStart,
                          nextInterview.durationMinutes,
                          nextInterview.timeZone
                        )}{' '}
                        ({nextInterview.durationMinutes} min)
                      </span>
                    </div>
                  </div>
                </div>
                <Link
                  to="/applicant/interviews"
                  className="w-full inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors"
                >
                  Open interviews
                </Link>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-text-muted leading-relaxed">
                  No upcoming interviews are currently scheduled.
                </p>
                <Link
                  to="/applicant/interviews"
                  className="inline-block text-xs font-medium text-primary hover:underline"
                >
                  View interview history
                </Link>
              </div>
            )}
          </section>

          {/* Profile Completion (shared calculation with Profile page) */}
          <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <h2 className="font-semibold text-text-main">Profile completeness</h2>
              <span className="font-mono font-semibold text-text-main tabular-nums">
                {profileCompletion.percent}%
              </span>
            </div>
            <div
              className="h-2 rounded-full bg-surface-subtle overflow-hidden"
              role="progressbar"
              aria-valuenow={profileCompletion.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Profile completeness"
            >
              <div
                className="h-full bg-primary rounded-full transition-[width] duration-300"
                style={{ width: `${profileCompletion.percent}%` }}
              />
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              {profileCompletion.missingFields.length === 0
                ? `${profileCompletion.completedCount} of ${profileCompletion.totalCount} profile fields completed.`
                : `Missing: ${profileCompletion.missingFields.join(', ')}.`}
            </p>
            <Link
              to="/applicant/profile"
              className="inline-block text-xs font-medium text-primary hover:underline"
            >
              {profileCompletion.missingFields.length === 0 ? 'Review profile' : 'Update profile'}
            </Link>
          </section>
        </div>
      </div>

      {/* Recently Posted Openings */}
      <section className="bg-surface/95 border border-border rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-text-main">Recently posted openings</h2>
          <Link to="/applicant/jobs" className="text-xs font-medium text-primary hover:underline">
            Explore all jobs
          </Link>
        </div>
        {recentOpenings.length === 0 ? (
          <div className="p-8 text-center text-sm text-text-muted">
            No open positions are available right now.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {recentOpenings.map((job) => {
              const isApplied = appliedJobIds.includes(job.id);
              const isSaved = savedJobIds.includes(job.id);
              return (
                <div
                  key={job.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-surface-hover/40 transition-colors"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="text-sm font-semibold text-text-main">{job.title}</span>
                      {isApplied && <StatusLabel status="Applied" />}
                      {!isApplied && isSaved && <StatusLabel status="Saved" />}
                    </div>
                    <div className="text-xs text-text-muted">
                      {job.company} — {job.location} ({job.arrangement}), {job.employmentType},{' '}
                      {job.salaryLabel}
                    </div>
                  </div>
                  <Link
                    to={`/applicant/jobs?query=${encodeURIComponent(job.title)}`}
                    className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors w-fit shrink-0 whitespace-nowrap"
                  >
                    View role
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

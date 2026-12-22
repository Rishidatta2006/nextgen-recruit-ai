import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Clock,
  Video,
  CheckCircle2,
  AlertCircle,
  X,
  Mic,
  Camera,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import {
  type CompletedInterview,
  type ScheduledInterview,
  useApplicantData,
} from '../../context/applicantDataContextValue';
import { useAuth } from '../../context/authContextValue';
import {
  fetchApplicantApplications,
  fetchApplicantInterviewsWithMeta,
} from '../../services/applicantService';
import { fetchAssessmentAvailability } from '../../services/assessmentService';
import { normalizeApiError } from '../../services/apiErrors';
import {
  UNAVAILABLE_ASSESSMENT_AVAILABILITY,
  type AssessmentAvailability,
} from '../../types/assessment';
import {
  classifyInterviewRecord,
  formatNaiveDateTime,
  isNaiveDateTimeInPast,
  isSafeMeetingUrl,
  type ApplicantApplicationRecord,
  type ApplicantInterviewRecord,
} from '../../types/applicant';
import {
  formatCalendarDate,
  formatTimeRange,
  getRelativeDayLabel,
} from '../../lib/dateFormat';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

/**
 * Authenticated production Interviews page backed by GET /applicant/interviews.
 * Cross-references GET /applicant/applications to exclude scheduled rows that
 * already carry a final decision. Does NOT activate camera/microphone or monitoring.
 */
export function LiveApplicantInterviews() {
  const { user } = useAuth();
  const requestIdRef = useRef(0);

  const [interviews, setInterviews] = useState<ApplicantInterviewRecord[] | null>(null);
  const [interviewTimezone, setInterviewTimezone] = useState<string | null>(null);
  const [applications, setApplications] = useState<ApplicantApplicationRecord[] | null>(null);
  const [availability, setAvailability] = useState<AssessmentAvailability>(
    UNAVAILABLE_ASSESSMENT_AVAILABILITY
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    const reqId = (requestIdRef.current += 1);
    setLoading(true);
    setError(null);
    try {
      const [ivRes, appList, flags] = await Promise.all([
        fetchApplicantInterviewsWithMeta(signal),
        fetchApplicantApplications(signal),
        fetchAssessmentAvailability(signal),
      ]);
      if (signal?.aborted || requestIdRef.current !== reqId) return;
      setInterviews(ivRes.interviews);
      setInterviewTimezone(ivRes.interviewTimezone);
      setApplications(appList);
      setAvailability(flags);
    } catch (err) {
      if (signal?.aborted || requestIdRef.current !== reqId) return;
      setInterviews(null);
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
      setInterviews(null);
      setApplications(null);
      setAvailability(UNAVAILABLE_ASSESSMENT_AVAILABILITY);
      void load(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [load, user?.user_id]);

  const { activeList, historyList } = useMemo(() => {
    const list = interviews ?? [];
    const activeAppIds = applications
      ? new Set(applications.filter((a) => a.interview_scheduled).map((a) => a.application_id))
      : undefined;

    const active: ApplicantInterviewRecord[] = [];
    const history: ApplicantInterviewRecord[] = [];
    for (const item of list) {
      if (classifyInterviewRecord(item, activeAppIds) === 'active') {
        active.push(item);
      } else {
        history.push(item);
      }
    }
    active.sort((a, b) => a.scheduled_time.localeCompare(b.scheduled_time));
    history.sort((a, b) => b.scheduled_time.localeCompare(a.scheduled_time));
    return { activeList: active, historyList: history };
  }, [interviews, applications]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Interviews
          </h1>
          <p className="text-sm text-text-muted">
            View latest scheduled interview details and historical records for your applications.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 transition-colors cursor-pointer w-fit"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {loading && !interviews ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center text-sm text-text-muted">
          Loading interviews...
        </div>
      ) : error ? (
        <div
          role="alert"
          className="bg-surface/95 border border-danger/30 rounded-xl p-10 text-center space-y-3"
        >
          <AlertCircle className="w-6 h-6 text-danger mx-auto" aria-hidden="true" />
          <p className="text-sm font-medium text-text-main">Unable to load interviews</p>
          <p className="text-xs text-text-muted">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-text-main">Active scheduled interviews</h2>
            {activeList.length === 0 ? (
              <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-1.5">
                <h3 className="text-sm font-semibold text-text-main">No active scheduled interviews</h3>
                <p className="text-xs text-text-muted">
                  Active interview sessions will appear here once scheduled by a recruiter.
                </p>
              </div>
            ) : (
              <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
                {activeList.map((item) => {
                  const isPast = isNaiveDateTimeInPast(item.scheduled_time);
                  const safeUrl = isSafeMeetingUrl(item.meeting_link);
                  return (
                    <div
                      key={item.interview_id}
                      className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                    >
                      <div className="space-y-2 max-w-2xl">
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          <h3 className="text-lg font-semibold text-text-main">{item.job_title}</h3>
                          <StatusLabel status={isPast ? 'Past scheduled time' : 'Scheduled'} />
                        </div>
                        <p className="text-sm text-text-muted">{item.company_name}</p>
                        <div className="space-y-1 text-xs text-text-muted">
                          <div className="flex items-center gap-1.5 font-mono tabular-nums">
                            <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>{formatNaiveDateTime(item.scheduled_time)}</span>
                          </div>
                          <p className="text-[11px] text-text-muted">
                            {interviewTimezone
                              ? `Server database timezone: ${interviewTimezone}.`
                              : 'Timezone not specified by server.'}
                            {isPast ? ' This scheduled time appears to be in the past.' : ''}
                          </p>
                        </div>
                        <p className="text-[11px] text-text-muted">
                          Meeting links open external rooms; authenticated room admission is not
                          enforced by this link.
                        </p>
                      </div>

                      <div className="shrink-0">
                        {safeUrl ? (
                          <a
                            href={item.meeting_link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
                          >
                            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>Open meeting link</span>
                          </a>
                        ) : (
                          <span className="text-xs font-medium text-text-muted">
                            Meeting link unavailable
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="space-y-4">
            <h2 className="text-base font-semibold text-text-main">Completed &amp; cancelled records</h2>
            {historyList.length === 0 ? (
              <div className="bg-surface/95 border border-border rounded-xl p-10 text-center text-sm text-text-muted">
                No completed or cancelled interview records exist yet.
              </div>
            ) : (
              <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
                {historyList.map((item) => {
                  const displayStatus =
                    item.status === 'cancelled'
                      ? 'Cancelled'
                      : item.status === 'completed'
                      ? 'Completed'
                      : 'Closed';
                  return (
                    <div
                      key={item.interview_id}
                      className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-semibold text-text-main">{item.job_title}</div>
                        <div className="text-xs text-text-muted">
                          {item.company_name} — {formatNaiveDateTime(item.scheduled_time)} (
                          {interviewTimezone ?? 'timezone not specified'})
                        </div>
                      </div>
                      <StatusLabel status={displayStatus} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {availability.ai_interview_enabled ? (
            <div className="space-y-2">
              <p className="text-xs text-text-muted leading-relaxed">
                Text-based AI interviews are enabled for eligible shortlisted applications. No
                camera, microphone, or monitoring is used on this page.
              </p>
              {(applications ?? [])
                .filter((a) => a.shortlisted && a.status !== 'Selected' && a.status !== 'Rejected')
                .map((app) => (
                  <Link
                    key={app.application_id}
                    to={`/applicant/ai-interview/${app.application_id}`}
                    className="inline-flex items-center mr-2 px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
                  >
                    Open text interview — {app.job_title}
                  </Link>
                ))}
            </div>
          ) : (
            <p className="text-xs text-text-muted leading-relaxed">
              Text-based AI interviews are currently disabled pending final activation review. No
              camera, microphone, or monitoring is used on this page.
            </p>
          )}
        </>
      )}
    </div>
  );
}

type DeviceCheckState = 'idle' | 'checking' | 'granted' | 'denied' | 'unavailable';

/**
 * Development-only preview Interviews page using synthetic ApplicantDataContext.
 */
export default function Interviews() {
  const { scheduledInterviews, completedInterviews } = useApplicantData();
  const [selectedReport, setSelectedReport] = useState<CompletedInterview | null>(null);
  const [setupInterview, setSetupInterview] = useState<ScheduledInterview | null>(null);
  const [deviceCheck, setDeviceCheck] = useState<DeviceCheckState>('idle');
  const [deviceMessage, setDeviceMessage] = useState<string>('');

  useEffect(() => {
    if (!selectedReport && !setupInterview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedReport(null);
        setSetupInterview(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedReport, setupInterview]);

  const openSetupModal = (interview: ScheduledInterview) => {
    setDeviceCheck('idle');
    setDeviceMessage('');
    setSetupInterview(interview);
  };

  const runDeviceCheck = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setDeviceCheck('unavailable');
      setDeviceMessage(
        'Camera and microphone checks are not supported in this browser or context.'
      );
      return;
    }

    setDeviceCheck('checking');
    setDeviceMessage('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      stream.getTracks().forEach((track) => track.stop());
      setDeviceCheck('granted');
      setDeviceMessage('Camera and microphone permissions are available and ready.');
    } catch {
      setDeviceCheck('denied');
      setDeviceMessage(
        'Unable to access your camera or microphone. Check browser permissions and try again.'
      );
    }
  };

  return (
    <div className="space-y-8">
      <div className="pb-6 border-b border-border space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
          Interviews
        </h1>
        <p className="text-sm text-text-muted">
          Review scheduled interview times, run a device check, and view summaries of completed rounds.
        </p>
      </div>

      <PreviewNotice />

      <section className="space-y-4">
        <h2 className="text-base font-semibold text-text-main">Scheduled sessions</h2>
        {scheduledInterviews.length === 0 ? (
          <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-1.5">
            <h3 className="text-sm font-semibold text-text-main">No scheduled interviews</h3>
            <p className="text-xs text-text-muted">
              Upcoming sessions will appear here once scheduled by a recruiter.
            </p>
          </div>
        ) : (
          <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
            {scheduledInterviews.map((item) => {
              const canCheckSetup = item.status === 'upcoming' || item.status === 'available';
              const statusLabel =
                item.status === 'available'
                  ? 'Ready to join'
                  : item.status === 'upcoming'
                  ? 'Scheduled'
                  : item.status === 'completed'
                  ? 'Completed'
                  : 'Unavailable';

              return (
                <div
                  key={item.id}
                  className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
                >
                  <div className="space-y-2.5 max-w-2xl">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <h3 className="text-lg font-semibold text-text-main">{item.role}</h3>
                        <StatusLabel status={statusLabel} />
                      </div>
                      <p className="text-sm text-text-muted">
                        {item.company} — {item.format}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-text-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {getRelativeDayLabel(item.scheduledStart)} (
                          {formatCalendarDate(item.scheduledStart, item.timeZone)})
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {formatTimeRange(
                            item.scheduledStart,
                            item.durationMinutes,
                            item.timeZone
                          )}{' '}
                          ({item.durationMinutes} min)
                        </span>
                      </span>
                    </div>
                    {item.topics.length > 0 && (
                      <div className="text-xs text-text-muted">
                        Topics: <span className="text-text-main">{item.topics.join(', ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {canCheckSetup ? (
                      <button
                        type="button"
                        onClick={() => openSetupModal(item)}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Video className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Check setup &amp; join</span>
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-text-muted">{statusLabel}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-base font-semibold text-text-main">Completed sessions</h2>
        {completedInterviews.length === 0 ? (
          <div className="bg-surface/95 border border-border rounded-xl p-10 text-center text-sm text-text-muted">
            No completed interview summaries are available yet.
          </div>
        ) : (
          <div className="bg-surface/95 border border-border rounded-xl divide-y divide-border overflow-hidden">
            {completedInterviews.map((session) => (
              <div
                key={session.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-surface-hover/30 transition-colors"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-sm font-semibold text-text-main">{session.role}</div>
                  <div className="text-xs text-text-muted">
                    {session.company} — completed{' '}
                    <time dateTime={session.completedAt}>
                      {formatCalendarDate(session.completedAt)}
                    </time>
                  </div>
                </div>
                <div className="flex items-center gap-5 shrink-0">
                  <div className="text-right">
                    <div className="text-sm font-bold font-mono text-text-main tabular-nums">
                      {session.score}%
                    </div>
                    <div className="text-xs text-text-muted">Sample score</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReport(session)}
                    className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap cursor-pointer"
                  >
                    View summary
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {setupInterview && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="interview-setup-title"
          onClick={() => setSetupInterview(null)}
        >
          <div
            className="w-full max-w-lg bg-surface border border-border rounded-xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="interview-setup-title" className="text-lg font-semibold text-text-main">
                  Pre-interview setup check
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  {setupInterview.role} — {setupInterview.company}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSetupInterview(null)}
                aria-label="Close setup check"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-4 py-3 px-4 rounded-lg border border-border bg-bg">
              <div className="flex items-center gap-3 text-sm text-text-main">
                <Camera className="w-4 h-4 text-text-muted" aria-hidden="true" />
                <Mic className="w-4 h-4 text-text-muted" aria-hidden="true" />
                <span>Camera &amp; microphone</span>
              </div>
              <button
                type="button"
                onClick={runDeviceCheck}
                disabled={deviceCheck === 'checking'}
                className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {deviceCheck === 'checking' ? 'Checking...' : 'Test devices'}
              </button>
            </div>
            {deviceMessage && (
              <div
                role={deviceCheck === 'granted' ? 'status' : 'alert'}
                className={`flex items-start gap-2 px-3.5 py-2.5 rounded-lg border text-xs ${
                  deviceCheck === 'granted'
                    ? 'border-success/25 bg-success/10 text-success'
                    : 'border-warning/30 bg-warning/10 text-warning'
                }`}
              >
                {deviceCheck === 'granted' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{deviceMessage}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => setSetupInterview(null)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {selectedReport && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="interview-summary-title"
          onClick={() => setSelectedReport(null)}
        >
          <div
            className="w-full max-w-lg bg-surface border border-border rounded-xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="interview-summary-title" className="text-lg font-semibold text-text-main">
                  {selectedReport.role}
                </h3>
                <p className="text-xs text-text-muted mt-0.5">
                  {selectedReport.company} — {formatCalendarDate(selectedReport.completedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                aria-label="Close summary"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center justify-between py-3 px-4 rounded-lg bg-surface-subtle border border-border">
              <span className="text-sm text-text-muted">Sample evaluation score</span>
              <span className="text-lg font-bold font-mono text-text-main tabular-nums">
                {selectedReport.score}%
              </span>
            </div>
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-text-main">Key strengths</h4>
              <ul className="space-y-1 text-sm text-text-muted list-disc list-inside">
                {selectedReport.strengths.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-1.5">
              <h4 className="text-sm font-medium text-text-main">Reviewer notes</h4>
              <p className="text-sm text-text-muted leading-relaxed">{selectedReport.feedback}</p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

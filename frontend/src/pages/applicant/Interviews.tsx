import { useEffect, useState } from 'react';
import { Calendar, Clock, Video, CheckCircle2, AlertCircle, X, Mic, Camera } from 'lucide-react';
import {
  type CompletedInterview,
  type ScheduledInterview,
  useApplicantData,
} from '../../context/ApplicantDataContext';
import {
  formatCalendarDate,
  formatTimeRange,
  getRelativeDayLabel,
} from '../../lib/dateFormat';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

type DeviceCheckState = 'idle' | 'checking' | 'granted' | 'denied' | 'unavailable';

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
      // Release tracks immediately after checking permission and availability.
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

      {/* Scheduled Sessions */}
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
                        <span>Check setup & join</span>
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

      {/* Preparation Guidance */}
      <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
        <h2 className="text-base font-semibold text-text-main">Before you begin</h2>
        <ul className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm text-text-muted">
          <li className="border-t border-border pt-3">
            Use a quiet space with a stable internet connection.
          </li>
          <li className="border-t border-border pt-3">
            Confirm browser permissions for your microphone and camera if required.
          </li>
          <li className="border-t border-border pt-3">
            Keep your resume and any required interview notes open for reference.
          </li>
        </ul>
      </section>

      {/* Completed Sessions */}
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

      {/* Pre-Session Device Check Modal */}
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

            <div className="text-xs text-text-muted space-y-1 bg-surface-subtle/70 border border-border rounded-lg p-3.5">
              <div className="font-medium text-text-main">Privacy and device access</div>
              <p className="leading-relaxed">
                Checking permissions only verifies local camera and microphone availability and
                immediately releases both devices. No recording, monitoring, or automated evaluation
                is active during this check.
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 py-3 px-4 rounded-lg border border-border bg-bg">
              <div className="flex items-center gap-3 text-sm text-text-main">
                <Camera className="w-4 h-4 text-text-muted" aria-hidden="true" />
                <Mic className="w-4 h-4 text-text-muted" aria-hidden="true" />
                <span>Camera & microphone</span>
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

            <p className="text-xs text-text-muted leading-relaxed">
              Live session joining is not connected in this frontend preview. Connect the backend
              interview room service to enforce access windows and launch live interviews.
            </p>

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

      {/* Summary Modal */}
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

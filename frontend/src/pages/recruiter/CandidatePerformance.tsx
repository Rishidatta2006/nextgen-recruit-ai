import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  Info,
  ClipboardList,
  Clock,
  FileText,
  X,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { useRecruiterData } from '../../context/recruiterDataContextValue';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';
import { formatCalendarDate } from '../../lib/dateFormat';
import { useAuth } from '../../context/authContextValue';
import {
  buildApplicantsReturnPath,
  formatAtsEvidence,
  formatCodingEvidence,
  formatExamEvidence,
  formatNaiveInterviewDateTime,
  getApplicantStatusDisplay,
  getCandidateActionPermissions,
  getNowInOffsetWallClock,
  isSafeMeetingUrl,
  isScheduledDateTimeInPast,
  MAX_SCHEDULE_NOTES_LENGTH,
  parsePositiveIntParam,
  parseRecruiterApplicantFilter,
  parseUtcOffsetMinutes,
  partitionCandidateInterviews,
  validateInterviewRescheduleInput,
  validateInterviewScheduleInput,
  type RecruiterApplicantsData,
  type RecruiterInterviewRecord,
  type RecruiterPostInterviewDecision,
  type RecruiterPreInterviewDecision,
} from '../../types/recruiter';
import {
  fetchRecruiterApplicants,
  fetchRecruiterInterviews,
  formatRecruiterApiError,
  isRequestAborted,
  rescheduleInterview,
  scheduleInterview,
  submitInterviewResult,
  submitRecruiterDecision,
} from '../../services/recruiterService';

type PendingDecision = 'Hired' | 'Rejected' | null;

type PendingConfirmAction =
  | { kind: 'invite' }
  | { kind: 'pre_reject' }
  | { kind: 'schedule'; scheduledTime: string; notes: string | null }
  | { kind: 'reschedule'; interviewId: number; currentTime: string; scheduledTime: string }
  | { kind: 'post_result'; decision: RecruiterPostInterviewDecision };

interface ActionNotice {
  tone: 'success' | 'conflict' | 'uncertain' | 'error';
  message: string;
}

function formatInterviewStatusLabel(status: string): string {
  const cleaned = status.trim().toLowerCase();
  if (cleaned === 'scheduled') return 'Scheduled';
  if (cleaned === 'completed') return 'Completed';
  if (cleaned === 'cancelled') return 'Cancelled';
  return 'Status unavailable';
}

function formatInterviewDecisionLabel(decision: string | null): string | null {
  const cleaned = (decision ?? '').trim().toLowerCase();
  if (cleaned === 'selected') return 'Selected';
  if (cleaned === 'rejected' || cleaned === 'reject') return 'Rejected';
  if (cleaned === 'pending') return 'Decision pending';
  return null;
}

export function LiveRecruiterCandidatePerformance() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;
  const [searchParams] = useSearchParams();

  const rawJobId = searchParams.get('job_id');
  const rawAppId = searchParams.get('application_id');
  const jobId = parsePositiveIntParam(rawJobId);
  const applicationId = parsePositiveIntParam(rawAppId);
  const returnFilter = parseRecruiterApplicantFilter(searchParams.get('filter'));
  const hasBothIds = jobId !== null && applicationId !== null;
  const hasMalformedIds =
    (rawJobId !== null && jobId === null) || (rawAppId !== null && applicationId === null);

  const [dataset, setDataset] = useState<RecruiterApplicantsData | null>(null);
  const [interviews, setInterviews] = useState<RecruiterInterviewRecord[] | null>(null);
  const [interviewsError, setInterviewsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(hasBothIds);
  const [error, setError] = useState<string | null>(null);

  // Scoped interactive state keyed by job_id:application_id to avoid stale flashes or effect resets.
  const routeKey = `${jobId ?? 'none'}:${applicationId ?? 'none'}`;
  const [openFormState, setOpenFormState] = useState<{
    key: string;
    mode: 'schedule' | 'reschedule' | null;
  }>({ key: routeKey, mode: null });
  const openFormMode = openFormState.key === routeKey ? openFormState.mode : null;

  const [scheduleDraftState, setScheduleDraftState] = useState<{
    key: string;
    date: string;
    time: string;
    notes: string;
    errors: { date?: string; time?: string; notes?: string };
  }>({
    key: routeKey,
    date: '',
    time: '',
    notes: '',
    errors: {},
  });
  const scheduleDraft =
    scheduleDraftState.key === routeKey
      ? scheduleDraftState
      : { key: routeKey, date: '', time: '', notes: '', errors: {} };

  const [rescheduleDraftState, setRescheduleDraftState] = useState<{
    key: string;
    date: string;
    time: string;
    errors: { date?: string; time?: string };
  }>({
    key: routeKey,
    date: '',
    time: '',
    errors: {},
  });
  const rescheduleDraft =
    rescheduleDraftState.key === routeKey
      ? rescheduleDraftState
      : { key: routeKey, date: '', time: '', errors: {} };

  const [confirmState, setConfirmState] = useState<{
    key: string;
    action: PendingConfirmAction | null;
  }>({ key: routeKey, action: null });
  const pendingConfirm = confirmState.key === routeKey ? confirmState.action : null;

  const [noticeState, setNoticeState] = useState<{
    key: string;
    notice: ActionNotice | null;
  }>({ key: routeKey, notice: null });
  const actionNotice = noticeState.key === routeKey ? noticeState.notice : null;

  const [uncertainLockKey, setUncertainLockKey] = useState<string | null>(null);
  const isUncertainLocked = uncertainLockKey === routeKey;

  const [attestedKey, setAttestedKey] = useState<string | null>(null);
  const hasInterviewAttestation = attestedKey === routeKey;

  const [isMutating, setIsMutating] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);
  const mutatingRef = useRef(false);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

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

  useEffect(() => {
    if (!pendingConfirm) return;
    const prevActive = document.activeElement;
    if (prevActive instanceof HTMLElement) {
      lastTriggerRef.current = prevActive;
    }
    const timer = window.setTimeout(() => {
      cancelButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !mutatingRef.current) {
        event.preventDefault();
        setConfirmState({ key: routeKey, action: null });
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
      if (lastTriggerRef.current && document.body.contains(lastTriggerRef.current)) {
        lastTriggerRef.current.focus();
      }
    };
  }, [pendingConfirm, routeKey]);

  useEffect(() => {
    abortRef.current?.abort();
    if (!hasBothIds || jobId === null) return;

    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    Promise.allSettled([
      fetchRecruiterApplicants(jobId, 'all', controller.signal),
      fetchRecruiterInterviews(controller.signal),
    ])
      .then(([appsRes, ivsRes]) => {
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeSessionKey
        ) {
          return;
        }
        if (appsRes.status === 'fulfilled') {
          setDataset(appsRes.value);
          setError(null);
        } else if (!isRequestAborted(appsRes.reason)) {
          setDataset(null);
          setError(formatRecruiterApiError(appsRes.reason, 'applicants_load').message);
        }

        if (ivsRes.status === 'fulfilled') {
          setInterviews(ivsRes.value);
          setInterviewsError(null);
        } else if (!isRequestAborted(ivsRes.reason)) {
          setInterviews(null);
          setInterviewsError(formatRecruiterApiError(ivsRes.reason, 'interviews_load').message);
        }
      })
      .finally(() => {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeSessionKey
        ) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [hasBothIds, jobId, applicationId]);

  const reload = useCallback(async () => {
    if (!hasBothIds || jobId === null) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeSessionKey = sessionKeyRef.current;

    setLoading(true);
    setError(null);
    setInterviewsError(null);
    try {
      const [appsRes, ivsRes] = await Promise.allSettled([
        fetchRecruiterApplicants(jobId, 'all', controller.signal),
        fetchRecruiterInterviews(controller.signal),
      ]);
      if (
        !mountedRef.current ||
        reqIdRef.current !== reqId ||
        sessionKeyRef.current !== activeSessionKey
      ) {
        return;
      }
      if (appsRes.status === 'fulfilled') {
        setDataset(appsRes.value);
      } else if (!isRequestAborted(appsRes.reason)) {
        setDataset(null);
        setError(formatRecruiterApiError(appsRes.reason, 'applicants_load').message);
      }

      if (ivsRes.status === 'fulfilled') {
        setInterviews(ivsRes.value);
        setInterviewsError(null);
      } else if (!isRequestAborted(ivsRes.reason)) {
        setInterviews(null);
        setInterviewsError(formatRecruiterApiError(ivsRes.reason, 'interviews_load').message);
      }

      // Clear uncertain-mutation lock only after an authoritative refresh of both sources succeeds.
      if (appsRes.status === 'fulfilled' && ivsRes.status === 'fulfilled') {
        setUncertainLockKey((prev) => (prev === routeKey ? null : prev));
      }
    } finally {
      if (
        mountedRef.current &&
        reqIdRef.current === reqId &&
        sessionKeyRef.current === activeSessionKey
      ) {
        setLoading(false);
      }
    }
  }, [hasBothIds, jobId, routeKey]);

  const returnPath = buildApplicantsReturnPath(jobId, returnFilter);

  // Never flash a previous job's candidate during navigation
  const matchedDataset = dataset && jobId !== null && dataset.job_id === jobId ? dataset : null;
  const isResolving = hasBothIds && (loading || (!matchedDataset && !error));
  const candidate =
    matchedDataset && applicationId !== null
      ? matchedDataset.applicants.find((a) => a.application_id === applicationId) ?? null
      : null;

  const statusDisplay = candidate ? getApplicantStatusDisplay(candidate) : null;
  const atsEvidence =
    candidate && matchedDataset
      ? formatAtsEvidence(candidate, matchedDataset.ats_threshold)
      : null;
  const examEvidence =
    candidate && matchedDataset
      ? formatExamEvidence(candidate, matchedDataset.exam_pass_threshold)
      : null;
  const codingEvidence = candidate ? formatCodingEvidence(candidate) : null;
  const permissions = candidate ? getCandidateActionPermissions(candidate) : null;

  const interviewPartition = useMemo(() => {
    if (!interviews || applicationId === null) {
      return {
        latestInterview: null,
        activeInterview: null,
        historicalInterviews: [],
        needsRefresh: Boolean(candidate?.latest_interview_id),
      };
    }
    return partitionCandidateInterviews(interviews, applicationId, candidate);
  }, [interviews, applicationId, candidate]);

  const serverTzLabel = matchedDataset?.interview_timezone ?? 'server database timezone';
  const serverOffsetMinutes = parseUtcOffsetMinutes(matchedDataset?.interview_timezone);
  const authoritativeNow = getNowInOffsetWallClock(serverOffsetMinutes);
  const effectiveActiveTime =
    interviewPartition.activeInterview?.time ??
    (candidate?.interview_scheduled ? candidate.interview_time : null);
  const effectiveActiveLink =
    interviewPartition.activeInterview?.meeting_link ??
    (candidate?.interview_scheduled ? candidate.interview_link : null);
  const effectiveActiveLinkSafe = isSafeMeetingUrl(effectiveActiveLink);
  const effectiveActiveInPast = isScheduledDateTimeInPast(effectiveActiveTime, authoritativeNow);
  const actionsDisabled = isMutating || isUncertainLocked;
  const interviewMutationBlocked =
    actionsDisabled || interviewPartition.needsRefresh || Boolean(interviewsError);

  const openConfirm = (action: PendingConfirmAction) => {
    if (mutatingRef.current || isUncertainLocked) return;
    setNoticeState({ key: routeKey, notice: null });
    setAttestedKey(null);
    setConfirmState({ key: routeKey, action });
  };

  const closeConfirm = () => {
    if (mutatingRef.current) return;
    setConfirmState({ key: routeKey, action: null });
  };

  const handleOpenScheduleForm = () => {
    if (mutatingRef.current || isUncertainLocked) return;
    setNoticeState({ key: routeKey, notice: null });
    setOpenFormState({ key: routeKey, mode: openFormMode === 'schedule' ? null : 'schedule' });
  };

  const handleOpenRescheduleForm = () => {
    if (mutatingRef.current || isUncertainLocked) return;
    setNoticeState({ key: routeKey, notice: null });
    setOpenFormState({ key: routeKey, mode: openFormMode === 'reschedule' ? null : 'reschedule' });
  };

  const handleScheduleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (mutatingRef.current) return;
    const validation = validateInterviewScheduleInput(
      {
        date: scheduleDraft.date,
        time: scheduleDraft.time,
        notes: scheduleDraft.notes,
      },
      getNowInOffsetWallClock(serverOffsetMinutes)
    );
    if (!validation.scheduledTime || Object.keys(validation.errors).length > 0) {
      setScheduleDraftState({
        key: routeKey,
        date: scheduleDraft.date,
        time: scheduleDraft.time,
        notes: scheduleDraft.notes,
        errors: validation.errors,
      });
      return;
    }
    setScheduleDraftState({
      key: routeKey,
      date: scheduleDraft.date,
      time: scheduleDraft.time,
      notes: scheduleDraft.notes,
      errors: {},
    });
    openConfirm({
      kind: 'schedule',
      scheduledTime: validation.scheduledTime,
      notes: validation.normalizedNotes,
    });
  };

  const handleRescheduleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (mutatingRef.current || !interviewPartition.activeInterview) return;
    const currentFormatted = formatNaiveInterviewDateTime(interviewPartition.activeInterview.time);
    const validation = validateInterviewRescheduleInput(
      { date: rescheduleDraft.date, time: rescheduleDraft.time },
      currentFormatted,
      getNowInOffsetWallClock(serverOffsetMinutes)
    );
    if (!validation.scheduledTime || Object.keys(validation.errors).length > 0) {
      setRescheduleDraftState({
        key: routeKey,
        date: rescheduleDraft.date,
        time: rescheduleDraft.time,
        errors: validation.errors,
      });
      return;
    }
    setRescheduleDraftState({
      key: routeKey,
      date: rescheduleDraft.date,
      time: rescheduleDraft.time,
      errors: {},
    });
    openConfirm({
      kind: 'reschedule',
      interviewId: interviewPartition.activeInterview.interview_id,
      currentTime: currentFormatted,
      scheduledTime: validation.scheduledTime,
    });
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm || !candidate || applicationId === null || mutatingRef.current) return;
    const activeAction = pendingConfirm;
    const activeSessionKey = sessionKeyRef.current;

    mutatingRef.current = true;
    setIsMutating(true);
    setNoticeState({ key: routeKey, notice: null });

    const contextMap = {
      invite: 'decision_mutation',
      pre_reject: 'decision_mutation',
      schedule: 'interview_schedule',
      reschedule: 'interview_reschedule',
      post_result: 'interview_result',
    } as const;

    try {
      let successMessage = '';
      if (activeAction.kind === 'invite' || activeAction.kind === 'pre_reject') {
        const decision: RecruiterPreInterviewDecision =
          activeAction.kind === 'invite' ? 'interview' : 'reject';
        await submitRecruiterDecision(applicationId, decision);
        successMessage =
          decision === 'interview'
            ? 'Interview invitation recorded. No meeting date, meeting link, or email/in-app notification was sent. You can now schedule an interview.'
            : 'Terminal rejection decision recorded for this application. No email or in-app notification was sent by this endpoint.';
      } else if (activeAction.kind === 'schedule') {
        const res = await scheduleInterview(applicationId, {
          scheduled_time: activeAction.scheduledTime,
          notes: activeAction.notes,
        });
        successMessage = `Interview #${res.interview_id} scheduled for ${formatNaiveInterviewDateTime(res.scheduled_time)} (${serverTzLabel}). An in-app notification was queued by the server; email delivery is not confirmed.`;
      } else if (activeAction.kind === 'reschedule') {
        const res = await rescheduleInterview({
          application_id: applicationId,
          expected_interview_id: activeAction.interviewId,
          expected_scheduled_time: activeAction.currentTime,
          scheduled_time: activeAction.scheduledTime,
        });
        successMessage = `Interview #${res.interview_id ?? activeAction.interviewId} rescheduled to ${formatNaiveInterviewDateTime(res.scheduled_time)} (${serverTzLabel}). An audit log record was committed atomically and an in-app notification was queued (email delivery is not confirmed).`;
      } else {
        await submitInterviewResult(applicationId, { decision: activeAction.decision });
        successMessage =
          activeAction.decision === 'selected'
            ? 'Selection decision recorded (terminal). Selection does not confirm an employment contract or completed hire. An in-app notification was queued by the server; email delivery is not confirmed.'
            : 'Rejection decision recorded (terminal). An in-app notification was queued by the server; email delivery is not confirmed.';
      }

      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) return;

      setConfirmState({ key: routeKey, action: null });
      setOpenFormState({ key: routeKey, mode: null });
      if (activeAction.kind === 'schedule') {
        setScheduleDraftState({ key: routeKey, date: '', time: '', notes: '', errors: {} });
      }
      if (activeAction.kind === 'reschedule') {
        setRescheduleDraftState({ key: routeKey, date: '', time: '', errors: {} });
      }
      setNoticeState({ key: routeKey, notice: { tone: 'success', message: successMessage } });
      await reload();
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeSessionKey) return;
      const mapped = formatRecruiterApiError(err, contextMap[activeAction.kind]);
      setConfirmState({ key: routeKey, action: null });

      if (mapped.isConflict) {
        setNoticeState({
          key: routeKey,
          notice: { tone: 'conflict', message: mapped.message },
        });
        await reload();
      } else if (mapped.isUncertainOutcome) {
        setUncertainLockKey(routeKey);
        setNoticeState({
          key: routeKey,
          notice: { tone: 'uncertain', message: mapped.message },
        });
      } else {
        setNoticeState({
          key: routeKey,
          notice: { tone: 'error', message: mapped.message },
        });
      }
    } finally {
      mutatingRef.current = false;
      if (mountedRef.current) {
        setIsMutating(false);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1.5 min-w-0">
          <Link
            to={returnPath}
            className="inline-block text-xs font-medium text-text-muted hover:text-text-main"
          >
            Back to applicants
          </Link>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main break-words">
            {candidate ? candidate.applicant_name : 'Candidate Review'}
          </h1>
          <p className="text-sm text-text-muted">
            {candidate && matchedDataset
              ? `${matchedDataset.job_title} · Application #${candidate.application_id}`
              : 'Evidence-based review for applications submitted to your job postings.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {hasBothIds && (
            <button
              type="button"
              onClick={() => void reload()}
              disabled={isResolving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${isResolving ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          )}
          <Link
            to={returnPath}
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap"
          >
            View applicants
          </Link>
        </div>
      </div>

      {/* Missing or malformed query parameters */}
      {!hasBothIds && (
        <section className="bg-surface border border-border rounded-xl p-8 space-y-3">
          <h2 className="text-base font-semibold text-text-main">
            {hasMalformedIds ? 'Invalid candidate identifiers' : 'No candidate selected'}
          </h2>
          <p className="text-sm text-text-muted leading-relaxed">
            {hasMalformedIds
              ? 'The job or application identifier in the address is invalid. Select an application from the Applicants page to review its evidence.'
              : 'Select an application from your job postings on the Applicants page to review job-relevant assessment evidence.'}
          </p>
          <Link
            to={buildApplicantsReturnPath(null, returnFilter)}
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Go to Applicants
          </Link>
        </section>
      )}

      {/* Request error (e.g. unauthorized job, network error) */}
      {hasBothIds && error && (
        <section
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-danger/35 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void reload()}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap cursor-pointer"
            >
              Retry
            </button>
            <Link
              to={returnPath}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-primary hover:bg-surface-hover transition-colors whitespace-nowrap"
            >
              Return to Applicants
            </Link>
          </div>
        </section>
      )}

      {/* Loading */}
      {isResolving && !error && (
        <div className="bg-surface border border-border rounded-xl p-8 text-sm text-text-muted">
          Loading candidate review...
        </div>
      )}

      {/* Authorized job loaded, but application_id not found */}
      {hasBothIds && !isResolving && !error && matchedDataset && !candidate && (
        <section className="bg-surface border border-border rounded-xl p-8 space-y-3">
          <h2 className="text-base font-semibold text-text-main">Application not found</h2>
          <p className="text-sm text-text-muted leading-relaxed">
            Application #{applicationId} was not found under {matchedDataset.job_title} for your account.
          </p>
          <Link
            to={returnPath}
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors whitespace-nowrap"
          >
            Return to Applicants
          </Link>
        </section>
      )}

      {/* Loaded Candidate Evidence */}
      {candidate &&
        matchedDataset &&
        statusDisplay &&
        atsEvidence &&
        examEvidence &&
        codingEvidence &&
        permissions && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-6">
            {/* Available Assessment Evidence */}
            <section className="bg-surface border border-border rounded-xl p-6 space-y-5">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-text-main">
                  Available assessment evidence
                </h2>
                <p className="text-xs text-text-muted">
                  Only job-relevant records returned by the backend are displayed. Missing evaluations are never treated as zero.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-border bg-bg/60 p-4 space-y-1">
                  <div className="text-xs font-medium text-text-muted">ATS screening score</div>
                  <div className="text-xl font-bold font-mono text-text-main tabular-nums">
                    {atsEvidence.valueText}
                  </div>
                  <p className="text-xs text-text-muted">{atsEvidence.stateLabel}</p>
                </div>

                <div className="rounded-lg border border-border bg-bg/60 p-4 space-y-1">
                  <div className="text-xs font-medium text-text-muted">Exam result</div>
                  <div className="text-xl font-bold font-mono text-text-main tabular-nums">
                    {examEvidence.valueText}
                  </div>
                  <p className="text-xs text-text-muted">{examEvidence.stateLabel}</p>
                </div>
              </div>
            </section>

            {/* Coding Submission Evidence */}
            <section className="bg-surface border border-border rounded-xl p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-text-main">
                  Coding submission evidence
                </h2>
                <p className="text-xs text-text-muted">{codingEvidence.submissionsNote}</p>
              </div>

              {codingEvidence.hasEvidence && (
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div className="rounded-lg border border-border bg-bg/60 p-4 space-y-1">
                    <dt className="text-xs text-text-muted">Selected submission score</dt>
                    <dd className="font-mono font-semibold text-text-main tabular-nums">
                      {codingEvidence.scoreText}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border bg-bg/60 p-4 space-y-1">
                    <dt className="text-xs text-text-muted">Test cases</dt>
                    <dd className="font-mono font-medium text-text-main tabular-nums">
                      {codingEvidence.testsText}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border bg-bg/60 p-4 space-y-1">
                    <dt className="text-xs text-text-muted">Submission status</dt>
                    <dd className="font-medium text-text-main">{codingEvidence.statusText}</dd>
                  </div>
                </dl>
              )}
            </section>

            {/* Explicit Human Interview & Decision Actions */}
            <section
              aria-labelledby="candidate-actions-heading"
              className="bg-surface border border-border rounded-xl p-6 space-y-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    id="candidate-actions-heading"
                    className="text-base font-semibold text-text-main"
                  >
                    Interview &amp; decision actions
                  </h2>
                  <span className="text-xs font-medium text-text-muted">
                    {permissions.stateLabel}
                  </span>
                </div>
                <p className="text-xs text-text-muted leading-relaxed">
                  {permissions.explanation}
                </p>
              </div>

              {permissions.hasPendingAtsNotice && (
                <div className="rounded-lg border border-border bg-bg/70 px-4 py-3 text-xs text-text-muted leading-relaxed">
                  ATS screening has not completed for this application. Any decision recorded here is
                  an explicit human override and will be stored as recorded.
                </div>
              )}

              {actionNotice && (
                <div
                  role={actionNotice.tone === 'success' ? 'status' : 'alert'}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs leading-relaxed ${
                    actionNotice.tone === 'success'
                      ? 'border-success/35 bg-success/5 text-text-main'
                      : actionNotice.tone === 'error'
                      ? 'border-danger/35 bg-danger/5 text-danger'
                      : 'border-border bg-bg/80 text-text-main'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {actionNotice.tone === 'success' ? (
                      <CheckCircle2
                        className="w-4 h-4 text-success shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : actionNotice.tone === 'error' ? (
                      <AlertCircle
                        className="w-4 h-4 text-danger shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="w-4 h-4 text-text-muted shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                    )}
                    <span>{actionNotice.message}</span>
                  </div>
                  {actionNotice.tone === 'uncertain' && (
                    <button
                      type="button"
                      onClick={() => void reload()}
                      disabled={isResolving || isMutating}
                      className="px-3 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Refresh current status
                    </button>
                  )}
                </div>
              )}

              {/* Primary action buttons */}
              {(permissions.canInvite ||
                permissions.canSchedule ||
                permissions.canReschedule ||
                permissions.canPreInterviewReject ||
                permissions.canRecordSelection ||
                permissions.canRecordPostInterviewRejection) && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {permissions.canInvite && (
                    <button
                      type="button"
                      onClick={() => openConfirm({ kind: 'invite' })}
                      disabled={actionsDisabled}
                      className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Invite to interview
                    </button>
                  )}

                  {permissions.canSchedule && (
                    <button
                      type="button"
                      onClick={handleOpenScheduleForm}
                      disabled={actionsDisabled}
                      className={`px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer ${
                        permissions.canInvite
                          ? 'border border-border bg-surface text-text-main hover:bg-surface-hover'
                          : 'bg-primary text-primary-fg hover:bg-primary-hover'
                      }`}
                    >
                      {openFormMode === 'schedule' ? 'Hide scheduling form' : 'Schedule interview'}
                    </button>
                  )}

                  {permissions.canReschedule && (
                    <button
                      type="button"
                      onClick={handleOpenRescheduleForm}
                      disabled={interviewMutationBlocked || !interviewPartition.activeInterview}
                      className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {openFormMode === 'reschedule'
                        ? 'Hide reschedule form'
                        : 'Reschedule interview'}
                    </button>
                  )}

                  {permissions.canRecordSelection && (
                    <button
                      type="button"
                      onClick={() => openConfirm({ kind: 'post_result', decision: 'selected' })}
                      disabled={interviewMutationBlocked || (candidate.interview_scheduled && !effectiveActiveInPast)}
                      className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Record selection
                    </button>
                  )}

                  {permissions.canPreInterviewReject && (
                    <button
                      type="button"
                      onClick={() => openConfirm({ kind: 'pre_reject' })}
                      disabled={actionsDisabled}
                      className="px-4 py-2 rounded-lg border border-danger/45 bg-surface text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Record rejection
                    </button>
                  )}

                  {permissions.canRecordPostInterviewRejection && (
                    <button
                      type="button"
                      onClick={() => openConfirm({ kind: 'post_result', decision: 'rejected' })}
                      disabled={interviewMutationBlocked || (candidate.interview_scheduled && !effectiveActiveInPast)}
                      className="px-4 py-2 rounded-lg border border-danger/45 bg-surface text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Record rejection
                    </button>
                  )}
                </div>
              )}

              {isUncertainLocked && (
                <p className="text-xs text-text-muted">
                  Actions are locked until you refresh and confirm the current backend status.
                </p>
              )}

              {permissions.canReschedule && !interviewPartition.activeInterview && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                  <span>
                    {interviewsError
                      ? 'Interview actions are disabled until the authoritative interview record loads.'
                      : 'Refresh to synchronize with the authoritative latest interview record.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void reload()}
                    disabled={isResolving || isMutating}
                    className="px-3 py-1 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    Refresh
                  </button>
                </div>
              )}

              {permissions.canRecordSelection &&
                candidate.interview_scheduled &&
                effectiveActiveTime &&
                !effectiveActiveInPast && (
                  <p className="text-xs text-text-muted">
                    Final selection or rejection is locked until after the scheduled interview time (
                    <span className="font-mono">{formatNaiveInterviewDateTime(effectiveActiveTime)}</span>{' '}
                    {serverTzLabel}).
                  </p>
                )}

              {/* Schedule Interview Form */}
              {permissions.canSchedule && openFormMode === 'schedule' && (
                <form
                  onSubmit={handleScheduleFormSubmit}
                  noValidate
                  className="rounded-lg border border-border bg-bg/60 p-4 sm:p-5 space-y-4"
                >
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-text-main">
                      Schedule interview for {candidate.applicant_name}
                    </h3>
                    <p className="text-xs text-text-muted leading-relaxed">
                      Job: {matchedDataset.job_title}. Scheduling generates a randomized external
                      meeting link and stores naive wall-clock time ({serverTzLabel}). You will review and confirm before saving.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label
                        htmlFor="schedule-interview-date"
                        className="block text-xs font-medium text-text-muted"
                      >
                        Interview date
                      </label>
                      <input
                        id="schedule-interview-date"
                        type="date"
                        value={scheduleDraft.date}
                        onChange={(e) =>
                          setScheduleDraftState({
                            ...scheduleDraft,
                            key: routeKey,
                            date: e.target.value,
                            errors: { ...scheduleDraft.errors, date: undefined },
                          })
                        }
                        aria-invalid={Boolean(scheduleDraft.errors.date)}
                        disabled={isMutating}
                        className="w-full h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
                      />
                      {scheduleDraft.errors.date && (
                        <p className="text-xs text-danger">{scheduleDraft.errors.date}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="schedule-interview-time"
                        className="block text-xs font-medium text-text-muted"
                      >
                        Interview time (24-hour, {serverTzLabel})
                      </label>
                      <input
                        id="schedule-interview-time"
                        type="time"
                        value={scheduleDraft.time}
                        onChange={(e) =>
                          setScheduleDraftState({
                            ...scheduleDraft,
                            key: routeKey,
                            time: e.target.value,
                            errors: { ...scheduleDraft.errors, time: undefined },
                          })
                        }
                        aria-invalid={Boolean(scheduleDraft.errors.time)}
                        disabled={isMutating}
                        className="w-full h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
                      />
                      {scheduleDraft.errors.time && (
                        <p className="text-xs text-danger">{scheduleDraft.errors.time}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="schedule-interview-notes"
                      className="block text-xs font-medium text-text-muted"
                    >
                      Optional pre-interview notes (internal, max {MAX_SCHEDULE_NOTES_LENGTH}{' '}
                      characters)
                    </label>
                    <textarea
                      id="schedule-interview-notes"
                      rows={2}
                      value={scheduleDraft.notes}
                      onChange={(e) =>
                        setScheduleDraftState({
                          ...scheduleDraft,
                          key: routeKey,
                          notes: e.target.value,
                          errors: { ...scheduleDraft.errors, notes: undefined },
                        })
                      }
                      aria-invalid={Boolean(scheduleDraft.errors.notes)}
                      disabled={isMutating}
                      className="w-full px-3 py-2 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
                      placeholder="Optional agenda or logistics note"
                    />
                    {scheduleDraft.errors.notes && (
                      <p className="text-xs text-danger">{scheduleDraft.errors.notes}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={isMutating}
                      className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      Review &amp; confirm schedule
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenFormState({ key: routeKey, mode: null })}
                      disabled={isMutating}
                      className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Reschedule Interview Form */}
              {permissions.canReschedule &&
                openFormMode === 'reschedule' &&
                interviewPartition.activeInterview && (
                  <form
                    onSubmit={handleRescheduleFormSubmit}
                    noValidate
                    className="rounded-lg border border-border bg-bg/60 p-4 sm:p-5 space-y-4"
                  >
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-text-main">
                        Reschedule interview #{interviewPartition.activeInterview.interview_id}
                      </h3>
                      <p className="text-xs text-text-muted leading-relaxed">
                        Current scheduled time:{' '}
                        <span className="font-mono text-text-main">
                          {formatNaiveInterviewDateTime(interviewPartition.activeInterview.time)}
                        </span>{' '}
                        ({serverTzLabel}). Confirming updates this existing
                        interview and queues an in-app notification without changing the meeting
                        link.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label
                          htmlFor="reschedule-interview-date"
                          className="block text-xs font-medium text-text-muted"
                        >
                          New date
                        </label>
                        <input
                          id="reschedule-interview-date"
                          type="date"
                          value={rescheduleDraft.date}
                          onChange={(e) =>
                            setRescheduleDraftState({
                              ...rescheduleDraft,
                              key: routeKey,
                              date: e.target.value,
                              errors: { ...rescheduleDraft.errors, date: undefined },
                            })
                          }
                          aria-invalid={Boolean(rescheduleDraft.errors.date)}
                          disabled={isMutating}
                          className="w-full h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
                        />
                        {rescheduleDraft.errors.date && (
                          <p className="text-xs text-danger">{rescheduleDraft.errors.date}</p>
                        )}
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="reschedule-interview-time"
                          className="block text-xs font-medium text-text-muted"
                        >
                          New time (24-hour, {serverTzLabel})
                        </label>
                        <input
                          id="reschedule-interview-time"
                          type="time"
                          value={rescheduleDraft.time}
                          onChange={(e) =>
                            setRescheduleDraftState({
                              ...rescheduleDraft,
                              key: routeKey,
                              time: e.target.value,
                              errors: { ...rescheduleDraft.errors, time: undefined },
                            })
                          }
                          aria-invalid={Boolean(rescheduleDraft.errors.time)}
                          disabled={isMutating}
                          className="w-full h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
                        />
                        {rescheduleDraft.errors.time && (
                          <p className="text-xs text-danger">{rescheduleDraft.errors.time}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="submit"
                        disabled={isMutating}
                        className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Review &amp; confirm reschedule
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenFormState({ key: routeKey, mode: null })}
                        disabled={isMutating}
                        className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

              <p className="text-[11px] text-text-muted leading-relaxed">
                Actions are guarded by backend transactions under strict first-writer-wins rules.
                Reversing terminal decisions and cancelling interviews are not currently supported.
              </p>
            </section>

            {/* Human Review Guidance */}
            <section className="bg-surface border border-border rounded-xl p-6 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-text-main">Human review guidance</h2>
                  <p className="text-xs text-text-muted leading-relaxed">
                    Assessment scores and screening results provide limited advisory evidence only and should be considered alongside job-relevant human review. These assessments are not presented as independently validated or bias-free, and no automated trust, risk, ranking, or hiring recommendations are displayed here.
                  </p>
                </div>
              </div>
            </section>
          </div>

          <aside className="lg:col-span-4 space-y-6 h-fit">
            {/* Application Summary */}
            <section className="bg-surface border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Application summary</h2>
              <dl className="divide-y divide-border text-sm">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-text-muted">Application ID</dt>
                  <dd className="font-mono text-text-main">#{candidate.application_id}</dd>
                </div>
                <div className="py-2.5 flex flex-col gap-0.5">
                  <dt className="text-xs text-text-muted">Job posting</dt>
                  <dd className="font-medium text-text-main break-words">
                    {matchedDataset.job_title}
                  </dd>
                </div>
                {candidate.email && (
                  <div className="py-2.5 flex flex-col gap-0.5">
                    <dt className="text-xs text-text-muted">Email</dt>
                    <dd className="font-medium text-text-main break-all">{candidate.email}</dd>
                  </div>
                )}
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-text-muted">Applied</dt>
                  <dd className="text-text-main whitespace-nowrap">
                    {candidate.applied_at ? formatCalendarDate(candidate.applied_at) : 'Unavailable'}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-text-muted">Resume</dt>
                  <dd className="text-text-main whitespace-nowrap">
                    {candidate.has_resume ? 'On file' : 'Not uploaded'}
                  </dd>
                </div>
              </dl>
              {candidate.has_resume && (
                <p className="text-xs text-text-muted pt-1 leading-relaxed">
                  Direct resume download requires a separately authorized backend endpoint.
                </p>
              )}
            </section>

            {/* Status & Interview Info */}
            <section className="bg-surface border border-border rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-text-main">Status &amp; interview</h2>
              <dl className="divide-y divide-border text-sm">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-text-muted">Application status</dt>
                  <dd className={`font-medium whitespace-nowrap ${statusDisplay.toneClass}`}>
                    {statusDisplay.label}
                  </dd>
                </div>
                {statusDisplay.detail && (
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-text-muted">Stage note</dt>
                    <dd className="text-xs text-text-main text-right">{statusDisplay.detail}</dd>
                  </div>
                )}
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-text-muted">Latest interview</dt>
                  <dd className="text-text-main whitespace-nowrap">
                    {candidate.interview_status
                      ? formatInterviewStatusLabel(candidate.interview_status)
                      : 'None recorded'}
                  </dd>
                </div>
                {effectiveActiveTime && (
                  <div className="py-2.5 flex flex-col gap-0.5">
                    <dt className="text-xs text-text-muted">Active scheduled time</dt>
                    <dd className="text-xs font-mono text-text-main">
                      {formatNaiveInterviewDateTime(effectiveActiveTime)}
                    </dd>
                    <dd className="text-[11px] text-text-muted">
                      {serverTzLabel}.
                      {effectiveActiveInPast ? ' This time appears to be in the past.' : ''}
                    </dd>
                  </div>
                )}
                {interviewPartition.activeInterview && (
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <dt className="text-text-muted">Interview ID</dt>
                    <dd className="font-mono text-text-main">
                      #{interviewPartition.activeInterview.interview_id}
                    </dd>
                  </div>
                )}
              </dl>

              {candidate.interview_scheduled && (
                <div className="space-y-1.5 pt-1">
                  {effectiveActiveLinkSafe && effectiveActiveLink ? (
                    <a
                      href={effectiveActiveLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center px-3.5 py-2 rounded-lg border border-border bg-surface text-xs font-medium text-primary hover:bg-surface-hover transition-colors whitespace-nowrap"
                    >
                      Open meeting link
                    </a>
                  ) : (
                    <p className="text-xs text-text-muted">Meeting link unavailable.</p>
                  )}
                  <p className="text-[11px] text-text-muted leading-relaxed">
                    Meeting links open external rooms; authenticated room admission is not enforced
                    by this link.
                  </p>
                </div>
              )}

              {interviewsError && (
                <p className="text-xs text-danger leading-relaxed">
                  Unable to load interview history: {interviewsError}
                </p>
              )}

              {interviewPartition.historicalInterviews.length > 0 && (
                <div className="pt-2 border-t border-border space-y-2.5">
                  <h3 className="text-xs font-semibold text-text-muted">
                    Interview history ({interviewPartition.historicalInterviews.length})
                  </h3>
                  <ul className="space-y-2">
                    {interviewPartition.historicalInterviews.map((iv) => {
                      const decisionLabel = formatInterviewDecisionLabel(iv.decision);
                      return (
                        <li
                          key={iv.interview_id}
                          className="rounded-lg border border-border bg-bg/60 p-3 text-xs space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-text-main">#{iv.interview_id}</span>
                            <span className="font-medium text-text-muted">
                              {formatInterviewStatusLabel(iv.status)}
                            </span>
                          </div>
                          <div className="font-mono text-text-muted">
                            {formatNaiveInterviewDateTime(iv.time)}
                          </div>
                          <div className="text-[11px] text-text-muted">
                            {serverTzLabel}.
                            {decisionLabel ? ` · ${decisionLabel}` : ''}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

      {/* Explicit Accessible Confirmation Dialog */}
      {pendingConfirm && candidate && matchedDataset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isMutating) {
              closeConfirm();
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="candidate-confirm-title"
            aria-describedby="candidate-confirm-desc"
            className="w-full max-w-md bg-surface border border-border rounded-xl p-6 space-y-4 shadow-xl"
          >
            <div className="space-y-1.5">
              <h2
                id="candidate-confirm-title"
                className="text-lg font-semibold text-text-main"
              >
                {pendingConfirm.kind === 'invite' && 'Confirm interview invitation'}
                {pendingConfirm.kind === 'pre_reject' && 'Confirm terminal rejection'}
                {pendingConfirm.kind === 'schedule' && 'Confirm interview schedule'}
                {pendingConfirm.kind === 'reschedule' && 'Confirm interview reschedule'}
                {pendingConfirm.kind === 'post_result' &&
                  (pendingConfirm.decision === 'selected'
                    ? 'Confirm selection decision'
                    : 'Confirm terminal rejection')}
              </h2>
              <p className="text-xs text-text-muted">
                {candidate.applicant_name} · {matchedDataset.job_title} · Application #
                {candidate.application_id}
              </p>
            </div>

            <div
              id="candidate-confirm-desc"
              className="text-sm text-text-main leading-relaxed space-y-2"
            >
              {pendingConfirm.kind === 'invite' && (
                <p>
                  This records an explicit interview invitation for this application. It does not
                  schedule a date, create a meeting link, or send an email/in-app notification.
                  Under strict first-writer-wins rules, you will not be able to overwrite this
                  invitation with a pre-interview rejection.
                </p>
              )}
              {pendingConfirm.kind === 'pre_reject' && (
                <p>
                  This records a terminal rejection decision for this application. It cannot be
                  reversed or changed in the current backend, and no rejection reason or email
                  delivery is sent by this endpoint.
                </p>
              )}
              {pendingConfirm.kind === 'schedule' && (
                <>
                  <p>
                    Scheduled time:{' '}
                    <span className="font-mono font-semibold">{pendingConfirm.scheduledTime}</span>{' '}
                    ({serverTzLabel}).
                  </p>
                  <p className="text-xs text-text-muted">
                    Creates a randomized external meeting link, records an interview invitation if
                    not already set, and queues an in-app notification (email delivery is not
                    confirmed). Cancellation is not currently supported.
                  </p>
                </>
              )}
              {pendingConfirm.kind === 'reschedule' && (
                <>
                  <p>
                    Move interview #{pendingConfirm.interviewId} from{' '}
                    <span className="font-mono">{pendingConfirm.currentTime}</span> to{' '}
                    <span className="font-mono font-semibold">{pendingConfirm.scheduledTime}</span>{' '}
                    ({serverTzLabel}).
                  </p>
                  <p className="text-xs text-text-muted">
                    Verifies interview identity and current schedule freshness, updates the
                    existing interview atomically with an audit log record, and queues an in-app
                    notification (email delivery is not confirmed).
                  </p>
                </>
              )}
              {pendingConfirm.kind === 'post_result' &&
                pendingConfirm.decision === 'selected' && (
                  <>
                    <p>
                      This records a terminal selection decision for this interview and application.
                      It cannot be reversed here, and does not represent a confirmed employment
                      contract or completed hire. An in-app notification will be queued by the
                      server (email delivery is not confirmed).
                    </p>
                    <label className="flex items-start gap-2.5 pt-1 text-xs text-text-main cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasInterviewAttestation}
                        onChange={(e) => setAttestedKey(e.target.checked ? routeKey : null)}
                        disabled={isMutating}
                        className="mt-0.5 shrink-0"
                      />
                      <span>
                        I confirm that this interview has actually taken place and I am ready to
                        record this terminal decision.
                      </span>
                    </label>
                  </>
                )}
              {pendingConfirm.kind === 'post_result' &&
                pendingConfirm.decision === 'rejected' && (
                  <>
                    <p>
                      This records a terminal rejection decision for this interview and application.
                      It cannot be reversed here, and no rejection reason field is supported by this
                      endpoint. An in-app notification will be queued by the server (email delivery
                      is not confirmed).
                    </p>
                    <label className="flex items-start gap-2.5 pt-1 text-xs text-text-main cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hasInterviewAttestation}
                        onChange={(e) => setAttestedKey(e.target.checked ? routeKey : null)}
                        disabled={isMutating}
                        className="mt-0.5 shrink-0"
                      />
                      <span>
                        I confirm that this interview has actually taken place and I am ready to
                        record this terminal decision.
                      </span>
                    </label>
                  </>
                )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                ref={cancelButtonRef}
                type="button"
                onClick={closeConfirm}
                disabled={isMutating}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedAction()}
                disabled={
                  isMutating ||
                  isUncertainLocked ||
                  (pendingConfirm.kind === 'post_result' && !hasInterviewAttestation)
                }
                className={`px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer ${
                  pendingConfirm.kind === 'pre_reject' ||
                  (pendingConfirm.kind === 'post_result' &&
                    pendingConfirm.decision === 'rejected')
                    ? 'border border-danger/55 bg-danger/12 text-danger hover:bg-danger/20'
                    : 'bg-primary text-primary-fg hover:bg-primary-hover'
                }`}
              >
                {isMutating
                  ? 'Saving...'
                  : pendingConfirm.kind === 'invite'
                  ? 'Confirm invitation'
                  : pendingConfirm.kind === 'pre_reject'
                  ? 'Confirm rejection'
                  : pendingConfirm.kind === 'schedule'
                  ? 'Confirm schedule'
                  : pendingConfirm.kind === 'reschedule'
                  ? 'Confirm reschedule'
                  : pendingConfirm.decision === 'selected'
                  ? 'Confirm selection'
                  : 'Confirm rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function formatDecisionTimestamp(date: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export default function CandidatePerformance() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { candidates, evaluations, moveCandidateStage, updateRecruiterNote } = useRecruiterData();

  const requestedId = searchParams.get('candidate') || 'cand-1';
  const candidate =
    candidates.find((c) => c.id === requestedId) ?? candidates[0] ?? null;
  const evaluation = candidate ? evaluations[candidate.id] : undefined;

  const draftKey = `${candidate?.id ?? 'none'}:${evaluation?.recruiterNote ?? ''}`;
  const [noteState, setNoteState] = useState<{ key: string; value: string }>(() => ({
    key: draftKey,
    value: evaluation?.recruiterNote ?? '',
  }));
  const noteDraft = noteState.key === draftKey ? noteState.value : (evaluation?.recruiterNote ?? '');
  const setNoteDraft = (nextValue: string) => setNoteState({ key: draftKey, value: nextValue });

  const [feedbackKey, setFeedbackKey] = useState<string>(draftKey);
  const [noteFeedback, setNoteFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const [pendingDecision, setPendingDecision] = useState<PendingDecision>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  const visibleNoteFeedback = feedbackKey === draftKey ? noteFeedback : null;
  const visibleActionFeedback = feedbackKey === draftKey ? actionFeedback : null;
  const activePendingDecision = feedbackKey === draftKey ? pendingDecision : null;

  useEffect(() => {
    if (!activePendingDecision) return;
    cancelBtnRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPendingDecision(null);
        setDecisionReason('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activePendingDecision]);

  const rubricSummary = useMemo(() => {
    if (!evaluation) {
      return { average: null as number | null, evaluatedCount: 0, totalCount: 0 };
    }
    const rated = evaluation.rubric.filter((item) => item.score !== null);
    if (rated.length === 0) {
      return {
        average: null as number | null,
        evaluatedCount: 0,
        totalCount: evaluation.rubric.length,
      };
    }
    const total = rated.reduce((sum, item) => sum + (item.score ?? 0), 0);
    return {
      average: total / rated.length,
      evaluatedCount: rated.length,
      totalCount: evaluation.rubric.length,
    };
  }, [evaluation]);

  const notedEventCount = useMemo(() => {
    if (!evaluation) return 0;
    return evaluation.sessionEvents.filter((event) => event.observed === 'note').length;
  }, [evaluation]);

  const handleCandidateChange = (nextId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('candidate', nextId);
    setSearchParams(nextParams, { replace: true });
  };

  const handleSaveNotes = () => {
    if (!candidate) return;
    const result = updateRecruiterNote(candidate.id, noteDraft.trim());
    setFeedbackKey(draftKey);
    setNoteFeedback(result);
  };

  const handleConfirmDecision = () => {
    if (!candidate || !activePendingDecision) return;
    const stamp = formatDecisionTimestamp(new Date());
    const trimmedReason = decisionReason.trim();
    const note = trimmedReason
      ? `${activePendingDecision} on ${stamp} — ${trimmedReason}`
      : `${activePendingDecision} on ${stamp} (preview session)`;
    const result = moveCandidateStage(candidate.id, activePendingDecision, note);
    setFeedbackKey(draftKey);
    setActionFeedback(result);
    setPendingDecision(null);
    setDecisionReason('');
  };

  const isDirtyNote = Boolean(evaluation && noteDraft !== evaluation.recruiterNote);

  if (!candidate) {
    return (
      <div className="space-y-6">
        <div className="pb-6 border-b border-border">
          <Link
            to="/recruiter/applicants"
            className="text-xs font-medium text-text-muted hover:text-text-main"
          >
            Back to pipeline
          </Link>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main mt-2">
            Candidate review
          </h1>
        </div>
        <div className="bg-surface/95 border border-border rounded-xl p-8 text-center space-y-2">
          <p className="text-sm font-medium text-text-main">No candidates available to review.</p>
          <Link
            to="/recruiter/applicants"
            className="inline-block text-sm font-medium text-primary hover:underline"
          >
            Return to hiring pipeline
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-2">
          <Link
            to="/recruiter/applicants"
            className="inline-block text-xs font-medium text-text-muted hover:text-text-main"
          >
            Back to pipeline
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
              {candidate.name}
            </h1>
            <StatusLabel status={candidate.status} className="text-sm" />
          </div>
          <p className="text-sm text-text-muted">
            {candidate.role} — {candidate.location} — {candidate.experience} experience
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2 mr-1">
            <label htmlFor="review-candidate-select" className="text-xs text-text-muted sr-only">
              Select candidate to review
            </label>
            <select
              id="review-candidate-select"
              value={candidate.id}
              onChange={(e) => handleCandidateChange(e.target.value)}
              className="h-9 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              {candidates.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.hasEvaluation ? 'Sample review' : 'No review'})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={candidate.status === 'Rejected'}
            onClick={() => {
              setFeedbackKey(draftKey);
              setPendingDecision('Rejected');
            }}
            className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap ${
              candidate.status === 'Rejected'
                ? 'bg-danger/10 text-danger border-danger/30 cursor-not-allowed'
                : 'border-border bg-surface text-danger hover:bg-danger/10 cursor-pointer'
            }`}
          >
            {candidate.status === 'Rejected' ? 'Rejected' : 'Reject'}
          </button>

          <button
            type="button"
            disabled={candidate.status === 'Hired'}
            onClick={() => {
              setFeedbackKey(draftKey);
              setPendingDecision('Hired');
            }}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              candidate.status === 'Hired'
                ? 'bg-success text-white cursor-not-allowed'
                : 'bg-primary text-primary-fg hover:bg-primary-hover cursor-pointer'
            }`}
          >
            {candidate.status === 'Hired' ? 'Marked as hired' : 'Move to hire'}
          </button>
        </div>
      </div>

      <PreviewNotice message="Demo preview mode — rubric scores, match percentages, and interview notes are sample data for display only. Final hiring decisions update this session only until connected to the backend API." />

      {visibleActionFeedback && (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-center gap-2.5 px-4 py-3 rounded-lg border text-sm ${
            visibleActionFeedback.ok
              ? 'bg-success/10 border-success/30 text-success'
              : 'bg-danger/10 border-danger/30 text-danger'
          }`}
        >
          {visibleActionFeedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{visibleActionFeedback.message}</span>
        </div>
      )}

      {evaluation?.lastDecisionNote && (
        <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-surface/95 border border-border text-sm text-text-main">
          <Clock className="w-4 h-4 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-medium">Session decision recorded: </span>
            <span className="text-text-muted">{evaluation.lastDecisionNote}</span>
          </div>
        </div>
      )}

      {!evaluation ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-8 bg-surface/95 border border-border rounded-xl p-8 space-y-4">
            <div className="flex items-start gap-3">
              <ClipboardList className="w-5 h-5 text-text-muted shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-text-main">
                  No structured interview evaluation recorded yet
                </h2>
                <p className="text-sm text-text-muted leading-relaxed">
                  {candidate.name} does not have a completed interview rubric in this preview
                  session. Complete a structured interview round before comparing rubric scores or
                  making a hiring recommendation.
                </p>
              </div>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                to="/recruiter/applicants"
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
              >
                Return to pipeline
              </Link>
              <button
                type="button"
                onClick={() => handleCandidateChange('cand-1')}
                className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
              >
                View Sarah Jenkins sample review
              </button>
            </div>
          </section>

          <aside className="lg:col-span-4 bg-surface/95 border border-border rounded-xl p-6 space-y-3 h-fit">
            <h2 className="text-base font-semibold text-text-main">Candidate summary</h2>
            <dl className="divide-y divide-border text-sm">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-text-muted">Role</dt>
                <dd className="font-medium text-text-main text-right">{candidate.role}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-text-muted">Stage</dt>
                <dd className="font-medium text-text-main">{candidate.status}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-text-muted">Experience</dt>
                <dd className="font-medium text-text-main">{candidate.experience}</dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-text-muted">Sample match</dt>
                <dd className="font-mono text-text-main tabular-nums">
                  {candidate.sampleMatchScore}% (advisory)
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      ) : (
        <>
          {/* Observable Summary Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-surface/95 border border-border rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-text-muted">Sample rubric average</div>
              <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
                {rubricSummary.average !== null
                  ? `${rubricSummary.average.toFixed(1)} / 5.0`
                  : 'Not rated'}
              </div>
              <p className="text-xs text-text-muted">
                {rubricSummary.evaluatedCount > 0
                  ? `Based on ${rubricSummary.evaluatedCount} of ${rubricSummary.totalCount} rubric dimensions`
                  : 'No scored dimensions yet'}
              </p>
            </div>

            <div className="bg-surface/95 border border-border rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-text-muted">Required sections completed</div>
              <div className="text-2xl font-bold font-mono text-text-main tabular-nums">
                {evaluation.completedSections} / {evaluation.totalSections}
              </div>
              <p className="text-xs text-text-muted">
                {evaluation.completedSections === evaluation.totalSections
                  ? 'All scheduled rubric sections recorded'
                  : 'Partial coverage — follow-up section pending'}
              </p>
            </div>

            <div className="bg-surface/95 border border-border rounded-xl p-5 space-y-1.5">
              <div className="text-xs font-medium text-text-muted">Session events</div>
              <div className="text-2xl font-bold text-text-main">
                {notedEventCount === 0
                  ? 'No disruptions recorded'
                  : `${notedEventCount} ${notedEventCount === 1 ? 'note' : 'notes'} recorded`}
              </div>
              <p className="text-xs text-text-muted">
                Operational log only — not an integrity judgment
              </p>
            </div>
          </div>

          {/* Advisory Summary Banner */}
          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-text-main">
                Advisory summary: {evaluation.advisorySummary}
              </h2>
              <span className="text-xs font-mono text-text-muted tabular-nums">
                Sample match: {candidate.sampleMatchScore}% (advisory)
              </span>
            </div>
            <p className="text-sm text-text-muted leading-relaxed max-w-4xl">
              {evaluation.advisoryRationale}
            </p>
            <div className="flex items-start gap-2.5 pt-2 border-t border-border text-xs text-text-muted">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-text-muted" aria-hidden="true" />
              <p>{evaluation.limitations}</p>
            </div>
          </section>

          {/* Main Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-6">
              {/* Structured Rubric */}
              <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-text-main">
                    Structured rubric (1–5 scale)
                  </h2>
                  <span className="text-xs text-text-muted">
                    Unrated dimensions are excluded from average
                  </span>
                </div>
                <div className="divide-y divide-border">
                  {evaluation.rubric.map((item) => {
                    const widthPct = item.score !== null ? Math.round((item.score / 5) * 100) : 0;
                    return (
                      <div key={item.label} className="py-4 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-center justify-between gap-4 text-sm">
                          <span className="font-medium text-text-main">{item.label}</span>
                          <span className="font-mono text-xs text-text-muted tabular-nums shrink-0">
                            {item.score !== null ? `${item.score} / 5` : 'Not evaluated'}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={`${item.label} rubric score`}
                          aria-valuemin={0}
                          aria-valuemax={5}
                          aria-valuenow={item.score ?? 0}
                          aria-valuetext={
                            item.score !== null ? `${item.score} out of 5` : 'Not evaluated'
                          }
                          className="h-2 rounded-full overflow-hidden bg-surface-subtle"
                        >
                          <svg
                            viewBox="0 0 100 8"
                            preserveAspectRatio="none"
                            className="w-full h-full block"
                            aria-hidden="true"
                          >
                            {item.score !== null && (
                              <rect
                                x="0"
                                y="0"
                                width={widthPct}
                                height="8"
                                rx="4"
                                className="fill-primary"
                              />
                            )}
                          </svg>
                        </div>
                        <p className="text-xs text-text-muted leading-relaxed">{item.evidence}</p>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Strengths & Areas to Probe */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-text-main">Observed strengths</h2>
                  <ul className="space-y-2.5 text-sm text-text-muted">
                    {evaluation.strengths.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="w-4 h-4 text-success shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-text-main">Areas to probe</h2>
                  <ul className="space-y-2.5 text-sm text-text-muted">
                    {evaluation.areasToProbe.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <AlertTriangle
                          className="w-4 h-4 text-warning shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>

              {/* Recruiter Notes */}
              <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="recruiter-review-notes"
                    className="text-base font-semibold text-text-main"
                  >
                    Recruiter notes
                  </label>
                  {isDirtyNote && (
                    <span className="text-xs text-warning">Unsaved changes</span>
                  )}
                </div>
                <p className="text-xs text-text-muted">
                  Record job-relevant observations or follow-up questions for the hiring team. Saved
                  for this preview session only.
                </p>
                <textarea
                  id="recruiter-review-notes"
                  rows={4}
                  value={noteDraft}
                  onChange={(e) => {
                    setNoteDraft(e.target.value);
                    if (noteFeedback) setNoteFeedback(null);
                  }}
                  placeholder="Add hiring panel notes, follow-up questions, or evidence references..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div aria-live="polite" className="text-xs">
                    {visibleNoteFeedback && (
                      <span className={visibleNoteFeedback.ok ? 'text-success' : 'text-danger'}>
                        {visibleNoteFeedback.message}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleSaveNotes}
                    disabled={!isDirtyNote && Boolean(visibleNoteFeedback?.ok)}
                    className="px-4 py-2 rounded-lg bg-surface border border-border text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    Save notes
                  </button>
                </div>
              </section>
            </div>

            <div className="lg:col-span-5 space-y-6">
              {/* Session Events */}
              <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
                <h2 className="text-base font-semibold text-text-main">Session events</h2>
                <ul className="divide-y divide-border text-sm">
                  {evaluation.sessionEvents.map((row) => (
                    <li
                      key={row.label}
                      className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4"
                    >
                      <span className="text-text-muted">{row.label}</span>
                      <span
                        className={`font-medium text-right ${
                          row.observed === 'note' ? 'text-warning' : 'text-text-main'
                        }`}
                      >
                        {row.detail}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-text-muted pt-3 border-t border-border leading-relaxed">
                  Automated session signals record observable logistics only. They cannot establish
                  candidate honesty, intent, or suitability for a role.
                </p>
              </section>

              {/* Interview Timeline */}
              <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-text-main">Interview timeline</h2>
                  <p className="text-xs text-text-muted">
                    Full transcripts and recordings are not connected in this preview.
                  </p>
                </div>
                <ol className="divide-y divide-border">
                  {evaluation.timeline.map((item) => (
                    <li key={`${item.timestamp}-${item.section}`} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-sm font-medium text-text-main">{item.section}</div>
                        <span
                          className={`text-xs font-medium shrink-0 ${
                            item.statusLabel === 'Pending' ? 'text-warning' : 'text-success'
                          }`}
                        >
                          {item.statusLabel}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-text-muted tabular-nums">
                        {item.timestamp}
                      </div>
                      <p className="text-xs text-text-muted leading-relaxed">{item.summary}</p>
                    </li>
                  ))}
                </ol>
                <div className="flex items-center gap-2 pt-3 border-t border-border text-xs text-text-muted">
                  <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Summary entries reflect sample data only.</span>
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {/* Decision Confirmation Modal */}
      {activePendingDecision && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
          role="dialog"
          aria-modal="true"
          aria-labelledby="decision-dialog-title"
          aria-describedby="decision-dialog-desc"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingDecision(null);
              setDecisionReason('');
            }
          }}
        >
          <div className="w-full max-w-md bg-surface border border-border rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 id="decision-dialog-title" className="text-lg font-semibold text-text-main">
                  {activePendingDecision === 'Hired'
                    ? `Move ${candidate.name} to hired?`
                    : `Reject ${candidate.name}?`}
                </h2>
                <p id="decision-dialog-desc" className="text-sm text-text-muted leading-relaxed">
                  {activePendingDecision === 'Hired'
                    ? 'Confirm that human reviewers have approved this hire. This updates the candidate stage for the current preview session.'
                    : 'Confirm that you want to move this candidate to Rejected. This updates the candidate stage for the current preview session.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => {
                  setPendingDecision(null);
                  setDecisionReason('');
                }}
                className="p-1 rounded-md text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="decision-note-input"
                className="block text-xs font-medium text-text-main"
              >
                Decision rationale <span className="font-normal text-text-muted">(optional)</span>
              </label>
              <textarea
                id="decision-note-input"
                rows={3}
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                placeholder="Briefly summarize the job-relevant rationale for this decision..."
                className="w-full px-3 py-2 rounded-lg bg-bg border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary resize-y"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                ref={cancelBtnRef}
                type="button"
                onClick={() => {
                  setPendingDecision(null);
                  setDecisionReason('');
                }}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDecision}
                className={`px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer ${
                  activePendingDecision === 'Rejected'
                    ? 'bg-danger hover:bg-danger/90'
                    : 'bg-primary hover:bg-primary-hover'
                }`}
              >
                {activePendingDecision === 'Hired' ? 'Confirm hire' : 'Confirm rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

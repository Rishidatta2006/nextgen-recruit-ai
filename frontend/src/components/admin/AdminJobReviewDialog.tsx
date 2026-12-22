import { useEffect, useId, useRef } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import { StatusLabel } from '../applicant/StatusBadge';
import {
  canRejectPendingJob,
  formatJobCreatedAt,
  formatJobDeadlineLabel,
  formatJobDisplayTitle,
  getJobApprovalBlockers,
  isJobDeadlineElapsed,
  parseJobSkillsList,
  type AdminJobAction,
  type AdminPendingJob,
} from '../../types/admin';

interface AdminJobReviewDialogProps {
  /** Snapshot captured when the administrator opened the dialog. Never live-mutated. */
  job: AdminPendingJob;
  mode: 'details' | AdminJobAction;
  submitting: boolean;
  errorMessage: string | null;
  openerRef: { current: HTMLElement | null };
  fallbackFocusRef: { current: HTMLElement | null };
  onClose: () => void;
  onSelectAction: (action: AdminJobAction) => void;
  onConfirm: (action: AdminJobAction) => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AdminJobReviewDialog({
  job,
  mode,
  submitting,
  errorMessage,
  openerRef,
  fallbackFocusRef,
  onClose,
  onSelectAction,
  onConfirm,
}: AdminJobReviewDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const jobTitle = formatJobDisplayTitle(job.title, job.job_id);
  const companyDisplay = job.company ?? 'Recruiter profile unavailable';
  const approvalBlockers = getJobApprovalBlockers(job);
  const deadlineAdvisory = isJobDeadlineElapsed(job.deadline_state);
  const canApprove = approvalBlockers.length === 0;
  const canReject = canRejectPendingJob(job);
  const skills = parseJobSkillsList(job.required_skills);

  useEffect(() => {
    const opener = openerRef.current;
    const fallback = fallbackFocusRef.current;
    return () => {
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus();
      } else if (fallback && typeof fallback.focus === 'function' && document.contains(fallback)) {
        fallback.focus();
      }
    };
  }, [openerRef, fallbackFocusRef]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [mode]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!submitting) {
          event.preventDefault();
          onClose();
        }
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null);

      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !dialogRef.current.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !dialogRef.current.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitting]);

  const title =
    mode === 'approve'
      ? 'Confirm job approval'
      : mode === 'reject'
      ? 'Confirm job rejection'
      : 'Job review details';

  const summaryText =
    mode === 'approve'
      ? `Approve "${jobTitle}" for ${companyDisplay}? Approval changes the job status from Pending to Approved so it may appear publicly when recruiter verification and application deadline rules remain satisfied. Approval does not guarantee the job will stay open for applications or imply an independent investigation of the company or role.`
      : mode === 'reject'
      ? `Reject "${jobTitle}" for ${companyDisplay}? Rejection prevents this pending job from becoming an approved listing under the existing backend lifecycle. This endpoint does not support a rejection reason, edit-and-resubmit workflow, audit log entry, or email notification.`
      : 'Inspect the job details, deadline, and recruiter verification status below before making an explicit decision.';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-surface border border-border rounded-xl text-text-main shadow-lg overflow-hidden"
      >
        <div className="p-6 pb-4 border-b border-border flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1 min-w-0">
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-text-main break-words">
              {title}
            </h2>
            <p className="text-xs text-text-muted break-words">
              Job #{job.job_id}
              {job.recruiter_id !== null ? ` · Recruiter profile #${job.recruiter_id}` : ''}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0 text-right">
            <div className="text-[11px] text-text-muted">
              Job status: <StatusLabel status="Pending" />
            </div>
            <div className="text-[11px] text-text-muted">
              Recruiter: <StatusLabel status={job.recruiter_verification_label} />
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          <p id={descId} className="text-sm text-text-muted leading-relaxed">
            {summaryText}
          </p>

          <div className="rounded-lg border border-border bg-surface-subtle/60 divide-y divide-border text-sm">
            <div className="p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Associated recruiter profile
              </h3>
              <dl className="space-y-1.5">
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Company name</dt>
                  <dd className="font-medium text-text-main break-words sm:text-right">
                    {job.company ?? 'Unavailable (recruiter profile missing)'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Company email</dt>
                  <dd className="text-text-main break-all sm:text-right">
                    {job.company_email ?? 'Not provided'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Verification status</dt>
                  <dd className="sm:text-right">
                    <StatusLabel status={job.recruiter_verification_label} />
                  </dd>
                </div>
              </dl>
            </div>

            <div className="p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Job metadata
              </h3>
              <dl className="space-y-1.5">
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Title</dt>
                  <dd className="font-medium text-text-main break-words sm:text-right">
                    {jobTitle}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Location</dt>
                  <dd className="text-text-main break-words sm:text-right">
                    {job.location ?? 'Not provided'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Job type</dt>
                  <dd className="text-text-main break-words sm:text-right">
                    {job.job_type ?? 'Not provided'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Salary</dt>
                  <dd className="text-text-main break-words sm:text-right">
                    {job.salary ?? 'Not provided'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Experience required</dt>
                  <dd className="text-text-main break-words sm:text-right">
                    {job.experience_required ?? 'Not provided'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Skill level</dt>
                  <dd className="text-text-main break-words sm:text-right">
                    {job.required_skill_level ?? 'Not provided'}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Application deadline</dt>
                  <dd className="text-text-main font-mono text-xs sm:text-right">
                    {formatJobDeadlineLabel(job.deadline_state)}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Job created</dt>
                  <dd className="text-text-main text-xs sm:text-right">
                    {formatJobCreatedAt(job.created_at)}
                  </dd>
                </div>
                <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                  <dt className="text-xs text-text-muted shrink-0">Required skills</dt>
                  <dd className="text-text-main break-words sm:text-right">
                    {skills.length > 0 ? skills.join(', ') : 'Not provided'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="p-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Job description
              </h3>
              <div className="rounded-md border border-border bg-surface p-3 text-sm text-text-main whitespace-pre-wrap break-words leading-relaxed">
                {job.description ?? 'No description provided.'}
              </div>
            </div>
          </div>

          {deadlineAdvisory && approvalBlockers.length === 0 && (
            <div
              role="status"
              className="rounded-lg border border-warning/45 bg-warning/5 px-3.5 py-2.5 text-xs text-text-main flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-warning" aria-hidden="true" />
              <span className="leading-relaxed">
                This deadline ({job.deadline_state.kind === 'valid' ? job.deadline_state.date : ''}) appears to have passed in your browser timezone. Approval remains enabled because the server-local date is authoritative and will reject expired jobs on submission.
              </span>
            </div>
          )}

          {approvalBlockers.length > 0 && (
            <div
              role="status"
              className="rounded-lg border border-danger/35 bg-danger/5 px-3.5 py-2.5 text-xs text-danger space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Approval blocked by backend prerequisites</span>
              </div>
              <ul className="list-disc list-inside space-y-0.5 pl-1">
                {approvalBlockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
              {canReject && (
                <p className="text-text-muted pt-0.5">
                  You may still reject this pending job posting.
                </p>
              )}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/5 px-3.5 py-2.5 text-xs text-danger"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-border bg-surface flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            {mode === 'details' ? 'Close' : 'Cancel'}
          </button>

          {mode === 'details' && (
            <>
              <button
                type="button"
                onClick={() => onSelectAction('reject')}
                disabled={!canReject || submitting}
                className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Reject</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectAction('approve')}
                disabled={!canApprove || submitting}
                className="h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Approve</span>
              </button>
            </>
          )}

          {mode === 'reject' && (
            <button
              type="button"
              onClick={() => onConfirm('reject')}
              disabled={!canReject || submitting}
              className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <X className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Submitting...' : 'Reject job'}</span>
            </button>
          )}

          {mode === 'approve' && (
            <button
              type="button"
              onClick={() => onConfirm('approve')}
              disabled={!canApprove || submitting}
              className="h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Submitting...' : 'Approve job'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

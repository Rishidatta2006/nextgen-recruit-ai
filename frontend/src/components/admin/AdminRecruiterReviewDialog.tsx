import { useEffect, useId, useRef } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import { StatusLabel } from '../applicant/StatusBadge';
import {
  formatRecruiterDisplayName,
  type AdminPendingRecruiter,
  type AdminRecruiterAction,
} from '../../types/admin';

interface AdminRecruiterReviewDialogProps {
  /** Snapshot captured when the administrator opened the dialog. Never live-mutated. */
  recruiter: AdminPendingRecruiter;
  mode: 'details' | AdminRecruiterAction;
  submitting: boolean;
  errorMessage: string | null;
  openerRef: { current: HTMLElement | null };
  onClose: () => void;
  onSelectAction: (action: AdminRecruiterAction) => void;
  onConfirm: (action: AdminRecruiterAction) => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AdminRecruiterReviewDialog({
  recruiter,
  mode,
  submitting,
  errorMessage,
  openerRef,
  onClose,
  onSelectAction,
  onConfirm,
}: AdminRecruiterReviewDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const companyDisplay = formatRecruiterDisplayName(recruiter.company, recruiter.recruiter_id);
  const canSubmit = recruiter.verification_status === 0 && Boolean(recruiter.review_revision);

  // Restore focus to opener on unmount and place safe focus on Cancel on mode transitions.
  useEffect(() => {
    const opener = openerRef.current;
    return () => {
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [openerRef]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [mode]);

  // Trap Tab focus inside dialog and allow Escape dismissal only when idle.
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
      ? 'Confirm recruiter approval'
      : mode === 'reject'
      ? 'Confirm recruiter rejection'
      : 'Recruiter review details';

  const summaryText =
    mode === 'approve'
      ? `Approve ${companyDisplay}? Approval permits this recruiter to submit jobs for administrator review under existing platform rules. It does not automatically approve existing jobs, establish independent company ownership, or complete external verification checks.`
      : mode === 'reject'
      ? `Reject ${companyDisplay}? Rejection prevents new job submissions until the recruiter profile is updated and approved under the existing backend lifecycle. This endpoint does not support a rejection reason or send email notifications, and existing approved jobs are not automatically removed here.`
      : `Review the company profile and recruiter account details below before making an explicit decision. No external verification documents or automated legitimacy checks are provided by the backend.`;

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
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-surface border border-border rounded-xl p-6 space-y-5 text-text-main shadow-lg"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-text-main">
              {title}
            </h2>
            <p className="text-xs text-text-muted break-words">
              Profile #{recruiter.recruiter_id}
            </p>
          </div>
          <StatusLabel status="Pending" />
        </div>

        <p id={descId} className="text-sm text-text-muted leading-relaxed">
          {summaryText}
        </p>

        <div className="rounded-lg border border-border bg-surface-subtle/60 divide-y divide-border text-sm">
          <div className="p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Company profile information
            </h3>
            <dl className="space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                <dt className="text-xs text-text-muted shrink-0">Company name</dt>
                <dd className="font-medium text-text-main break-words sm:text-right">
                  {recruiter.company ?? 'Not provided'}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                <dt className="text-xs text-text-muted shrink-0">Company email</dt>
                <dd className="text-text-main break-all sm:text-right">
                  {recruiter.company_email ?? 'Not provided'}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                <dt className="text-xs text-text-muted shrink-0">Company size</dt>
                <dd className="text-text-main break-words sm:text-right">
                  {recruiter.company_size ?? 'Not provided'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="p-4 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Recruiter account identity
            </h3>
            <dl className="space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                <dt className="text-xs text-text-muted shrink-0">Account name</dt>
                <dd className="text-text-main break-words sm:text-right">
                  {recruiter.name ?? 'Unavailable (account record missing)'}
                </dd>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-0.5 sm:gap-4">
                <dt className="text-xs text-text-muted shrink-0">Account email</dt>
                <dd className="text-text-main break-all sm:text-right">
                  {recruiter.email ?? 'Unavailable (account record missing)'}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {!canSubmit && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-border bg-surface-subtle px-3.5 py-2.5 text-xs text-text-muted"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              A valid review revision is unavailable for this record. Close this dialog and refresh the pending list before deciding.
            </span>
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

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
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
                disabled={!canSubmit || submitting}
                className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Reject</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectAction('approve')}
                disabled={!canSubmit || submitting}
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
              disabled={!canSubmit || submitting}
              className="h-10 px-4 rounded-lg bg-danger text-white text-sm font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <X className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Submitting...' : 'Reject recruiter'}</span>
            </button>
          )}

          {mode === 'approve' && (
            <button
              type="button"
              onClick={() => onConfirm('approve')}
              disabled={!canSubmit || submitting}
              className="h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Submitting...' : 'Approve recruiter'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

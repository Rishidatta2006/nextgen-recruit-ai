import { useEffect, useId, useRef } from 'react';
import { AlertCircle, Check } from 'lucide-react';
import { StatusLabel } from '../applicant/StatusBadge';
import { formatAccountCreatedAt } from '../../types/admin';
import {
  canApproveMcqQuestion,
  classifyMcqValidationStatus,
  formatMcqDifficultyLabel,
  type AdminMcqQuestion,
} from '../../types/adminMcq';

interface AdminMcqReviewDialogProps {
  question: AdminMcqQuestion;
  mode: 'details' | 'approve';
  submitting: boolean;
  errorMessage: string | null;
  openerRef: { current: HTMLElement | null };
  fallbackFocusRef: { current: HTMLElement | null };
  onClose: () => void;
  onSelectApprove: () => void;
  onConfirmApprove: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AdminMcqReviewDialog({
  question,
  mode,
  submitting,
  errorMessage,
  openerRef,
  fallbackFocusRef,
  onClose,
  onSelectApprove,
  onConfirmApprove,
}: AdminMcqReviewDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const statusInfo = classifyMcqValidationStatus(question.validation_status);
  const canApprove = canApproveMcqQuestion(question);
  const normalizedAns = question.correct_answer?.trim().toUpperCase() ?? null;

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

  const options = [
    { key: 'A', text: question.option_a },
    { key: 'B', text: question.option_b },
    { key: 'C', text: question.option_c },
    { key: 'D', text: question.option_d },
  ];

  const title = mode === 'approve' ? 'Confirm question approval' : 'Question details';
  const summaryText =
    mode === 'approve'
      ? `Approve MCQ question #${question.question_id}? Approval transitions validation status from pending to approved under the existing backend lifecycle. It does not imply independent factual verification or automated quality assessment. Existing questions cannot be edited or deleted after creation.`
      : 'Authorized administrator view — includes the stored correct answer key. Do not share answer keys with applicants or recruiters.';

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
        <div className="px-6 py-4 border-b border-border flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-text-main">
              {title}
            </h2>
            <p className="text-xs text-text-muted font-mono">
              Question #{question.question_id} · {question.question_type}
            </p>
          </div>
          <StatusLabel status={statusInfo.label} />
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          <p id={descId} className="text-sm text-text-muted leading-relaxed">
            {summaryText}
          </p>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-border bg-surface-subtle/50 p-4 text-xs">
            <div>
              <dt className="text-text-muted inline">Skill tag: </dt>
              <dd className="text-text-main font-medium inline break-words">
                {question.skill_tag || 'Not provided'}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted inline">Topic: </dt>
              <dd className="text-text-main inline break-words">
                {question.topic ?? 'Not provided'}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted inline">Difficulty: </dt>
              <dd className="text-text-main inline">
                {formatMcqDifficultyLabel(question.difficulty_level)}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted inline">Creator user ID: </dt>
              <dd className="text-text-main font-mono inline">
                {question.created_by !== null ? `#${question.created_by}` : 'Unavailable'}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-text-muted inline">Created: </dt>
              <dd className="text-text-main inline">
                {formatAccountCreatedAt(question.created_at)}
              </dd>
            </div>
          </dl>

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Question text
            </h3>
            <div className="rounded-lg border border-border bg-bg p-3.5 text-sm text-text-main whitespace-pre-wrap break-words leading-relaxed">
              {question.question_text || 'Empty question text.'}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Answer options (admin view)
            </h3>
            <ul className="space-y-2 text-sm">
              {options.map((opt) => {
                const isCorrect = normalizedAns === opt.key;
                return (
                  <li
                    key={opt.key}
                    className={`rounded-lg border p-3 flex items-start justify-between gap-3 ${
                      isCorrect
                        ? 'border-success/50 bg-success/5 text-text-main'
                        : 'border-border bg-surface text-text-main'
                    }`}
                  >
                    <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                      <span className="font-mono font-semibold mr-2">{opt.key}.</span>
                      <span>{opt.text ?? 'Missing option'}</span>
                    </div>
                    {isCorrect && (
                      <span className="text-xs font-semibold text-success shrink-0 whitespace-nowrap">
                        Correct answer
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {normalizedAns && !['A', 'B', 'C', 'D'].includes(normalizedAns) && (
              <p className="text-xs text-warning">
                Stored answer value is unsupported for approval.
              </p>
            )}
            {!normalizedAns && (
              <p className="text-xs text-warning">Stored answer key is missing.</p>
            )}
          </div>

          {question.content_issues.length > 0 && (
            <div
              role="status"
              className="rounded-lg border border-warning/45 bg-warning/5 p-3.5 text-xs text-text-main space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 text-warning" aria-hidden="true" />
                <span>Legacy or invalid question content</span>
              </div>
              <ul className="list-disc list-inside space-y-0.5 pl-1 text-text-muted">
                {question.content_issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
              <p className="text-text-muted pt-0.5">
                Stored question records cannot be edited or deleted through this interface; approval is blocked until valid content exists.
              </p>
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

          {mode === 'details' && canApprove && (
            <button
              type="button"
              onClick={onSelectApprove}
              disabled={submitting}
              className="h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Approve</span>
            </button>
          )}

          {mode === 'approve' && (
            <button
              type="button"
              onClick={onConfirmApprove}
              disabled={!canApprove || submitting}
              className="h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Approving...' : 'Approve question'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

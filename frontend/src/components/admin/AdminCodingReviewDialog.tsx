import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, Lock } from 'lucide-react';
import { formatAccountCreatedAt } from '../../types/admin';
import {
  codePointLength,
  formatCodingDifficultyLabel,
  formatCodingLanguageLabel,
  formatTimeLimitLabel,
  type AdminCodingQuestion,
} from '../../types/adminCoding';
import {
  fetchAdminCodingQuestionById,
  formatCodingApiError,
} from '../../services/adminCodingService';
import { isAdminRequestAborted } from '../../services/adminService';

interface AdminCodingReviewDialogProps {
  question: AdminCodingQuestion;
  sessionKey: string;
  openerRef: { current: HTMLElement | null };
  fallbackFocusRef: { current: HTMLElement | null };
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function hasEdgeWhitespace(value: string): boolean {
  return value.length > 0 && value !== value.trim();
}

function hasBlankLine(value: string): boolean {
  return value.includes('\n\n') || value.startsWith('\n') || value.endsWith('\n');
}

function WhitespaceBox({
  value,
  emptyLabel = 'Empty string ("")',
  nullLabel = 'Not provided',
}: {
  value: string | null;
  emptyLabel?: string;
  nullLabel?: string;
}) {
  if (value === null) {
    return <p className="text-xs italic text-text-muted">{nullLabel}</p>;
  }
  if (value === '') {
    return (
      <div className="rounded-lg border border-dashed border-border bg-bg px-3 py-2 text-xs italic text-text-muted font-mono">
        {emptyLabel}
      </div>
    );
  }
  const edgeWs = hasEdgeWhitespace(value);
  const blankLn = hasBlankLine(value);
  return (
    <div className="space-y-1">
      <pre className="rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-xs text-text-main whitespace-pre-wrap break-words leading-relaxed">
        {value}
      </pre>
      <p className="text-[11px] font-mono text-text-muted tabular-nums">
        {codePointLength(value)} code points
        {edgeWs ? ' · contains leading/trailing whitespace' : ''}
        {blankLn ? ' · contains leading, trailing, or blank line' : ''}
      </p>
    </div>
  );
}

export function AdminCodingReviewDialog({
  question,
  sessionKey,
  openerRef,
  fallbackFocusRef,
  onClose,
}: AdminCodingReviewDialogProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);

  const [detailState, setDetailState] = useState<{
    sessionKey: string;
    questionId: number;
    loading: boolean;
    detail: AdminCodingQuestion | null;
    warning: string | null;
  }>({
    sessionKey,
    questionId: question.id,
    loading: true,
    detail: null,
    warning: null,
  });

  const [expandedCases, setExpandedCases] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const activeKey = sessionKey;
    const targetId = question.id;

    fetchAdminCodingQuestionById(targetId, controller.signal)
      .then((fresh) => {
        if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;
        setDetailState({
          sessionKey: activeKey,
          questionId: targetId,
          loading: false,
          detail: fresh,
          warning: null,
        });
      })
      .catch((err) => {
        if (
          isAdminRequestAborted(err) ||
          !mountedRef.current ||
          sessionKeyRef.current !== activeKey
        ) {
          return;
        }
        const mapped = formatCodingApiError(err, 'detail');
        setDetailState({
          sessionKey: activeKey,
          questionId: targetId,
          loading: false,
          detail: null,
          warning: `Could not reload latest detail (${mapped.message}). Showing the snapshot from the directory listing.`,
        });
      });

    return () => {
      controller.abort();
    };
  }, [question.id, sessionKey]);

  useEffect(() => {
    const opener = openerRef.current;
    const fallback = fallbackFocusRef.current;
    const rafId = window.requestAnimationFrame(() => {
      closeBtnRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus();
      } else if (fallback && typeof fallback.focus === 'function' && document.contains(fallback)) {
        fallback.focus();
      }
    };
  }, [openerRef, fallbackFocusRef]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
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
  }, [onClose]);

  const currentDetail =
    detailState.sessionKey === sessionKey && detailState.questionId === question.id
      ? detailState
      : null;
  const activeQuestion = currentDetail?.detail ?? question;
  const loadingDetail = currentDetail?.loading ?? false;
  const detailWarning = currentDetail?.warning ?? null;

  const toggleCase = (idx: number) => {
    setExpandedCases((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/55 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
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
        className="w-full max-w-3xl max-h-[92vh] flex flex-col bg-surface border border-border rounded-xl text-text-main shadow-lg overflow-hidden"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-border flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-text-main break-words">
              {activeQuestion.title || `Coding question #${activeQuestion.id}`}
            </h2>
            <p className="text-xs text-text-muted font-mono">
              Question #{activeQuestion.id} · {formatCodingDifficultyLabel(activeQuestion.difficulty)} ·{' '}
              {formatTimeLimitLabel(activeQuestion.time_limit)}
            </p>
          </div>
          <span className="text-xs font-medium text-text-muted border border-border bg-surface-subtle rounded-md px-2 py-0.5 whitespace-nowrap shrink-0">
            Read-only
          </span>
        </div>

        <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          <p id={descId} className="text-xs text-text-muted leading-relaxed">
            Authorized administrator view — includes stored hidden test cases. Do not share hidden test cases with applicants or recruiters. Existing records cannot be edited, deleted, approved, or archived through this interface.
          </p>

          {loadingDetail && (
            <p role="status" aria-live="polite" className="text-xs text-text-muted">
              Loading authoritative record detail...
            </p>
          )}

          {detailWarning && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-warning/45 bg-warning/5 px-3.5 py-2.5 text-xs text-text-main"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-warning" aria-hidden="true" />
              <span>{detailWarning}</span>
            </div>
          )}

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-border bg-surface-subtle/50 p-4 text-xs">
            <div>
              <dt className="text-text-muted inline">Difficulty: </dt>
              <dd className="text-text-main font-medium inline">
                {formatCodingDifficultyLabel(activeQuestion.difficulty)}
              </dd>
            </div>
            <div>
              <dt className="text-text-muted inline">Time limit: </dt>
              <dd className="text-text-main font-mono inline">
                {formatTimeLimitLabel(activeQuestion.time_limit)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-text-muted inline">Supported languages: </dt>
              <dd className="text-text-main inline break-words">
                {activeQuestion.effective_languages.length > 0
                  ? activeQuestion.effective_languages
                      .map((l) => formatCodingLanguageLabel(l))
                      .join(', ')
                  : 'None / invalid'}
              </dd>
            </div>
            {activeQuestion.language !== null && (
              <div className="sm:col-span-2">
                <dt className="text-text-muted inline">Legacy language CSV: </dt>
                <dd className="text-text-main font-mono inline break-words">
                  {activeQuestion.language || 'Empty string ("")'}
                </dd>
              </div>
            )}
            <div className="sm:col-span-2">
              <dt className="text-text-muted inline">Created: </dt>
              <dd className="text-text-main inline">
                {formatAccountCreatedAt(activeQuestion.created_at)}
              </dd>
            </div>
          </dl>

          {activeQuestion.content_issues.length > 0 && (
            <div
              role="status"
              className="rounded-lg border border-warning/45 bg-warning/5 p-3.5 text-xs text-text-main space-y-1.5"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-4 h-4 shrink-0 text-warning" aria-hidden="true" />
                <span>Legacy or invalid stored content</span>
              </div>
              <ul className="list-disc list-inside space-y-0.5 pl-1 text-text-muted">
                {activeQuestion.content_issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
              <p className="text-text-muted pt-0.5">
                Stored values are shown verbatim and are not repaired or marked ready for execution.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Description
            </h3>
            <div className="rounded-lg border border-border bg-bg p-3.5 text-sm text-text-main whitespace-pre-wrap break-words leading-relaxed">
              {activeQuestion.description || 'Empty description.'}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Input format
              </h3>
              <div className="rounded-lg border border-border bg-bg p-3 text-xs text-text-main whitespace-pre-wrap break-words leading-relaxed">
                {activeQuestion.input_format ?? (
                  <span className="italic text-text-muted">Not provided</span>
                )}
              </div>
            </div>
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Output format
              </h3>
              <div className="rounded-lg border border-border bg-bg p-3 text-xs text-text-main whitespace-pre-wrap break-words leading-relaxed">
                {activeQuestion.output_format ?? (
                  <span className="italic text-text-muted">Not provided</span>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Constraints
            </h3>
            <div className="rounded-lg border border-border bg-bg p-3 text-xs text-text-main whitespace-pre-wrap break-words leading-relaxed">
              {activeQuestion.constraints ?? (
                <span className="italic text-text-muted">Not provided</span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Sample input
              </h3>
              <WhitespaceBox value={activeQuestion.sample_input} />
            </div>
            <div className="space-y-1.5 min-w-0">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                Sample output
              </h3>
              <WhitespaceBox value={activeQuestion.sample_output} />
            </div>
          </div>

          <section aria-label="Hidden test cases" className="space-y-3 border-t border-border pt-4">
            <div className="space-y-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-main inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-text-muted" aria-hidden="true" />
                <span>
                  Hidden test cases (
                  {activeQuestion.hidden_test_case_count === null
                    ? 'malformed'
                    : activeQuestion.hidden_test_case_count}
                  )
                </span>
              </h3>
              <p className="text-[11px] text-text-muted leading-relaxed">
                Collapsing entries below only hides them visually; it does not restrict access to hidden test-case data already returned to this authorized administrator API session.
              </p>
            </div>

            {activeQuestion.hidden_test_case_count === null && (
              <div
                role="status"
                className="rounded-lg border border-warning/45 bg-warning/5 p-3 text-xs text-text-main"
              >
                Stored hidden_test_cases JSON is malformed and cannot be rendered as a valid list of test cases.
              </div>
            )}

            {activeQuestion.hidden_test_case_count === 0 && (
              <div
                role="status"
                className="rounded-lg border border-warning/45 bg-warning/5 p-3 text-xs text-text-main"
              >
                No hidden test cases are stored on this record. Usability for assessment execution has not been established.
              </div>
            )}

            {activeQuestion.hidden_test_cases.length > 0 && (
              <ul className="space-y-2">
                {activeQuestion.hidden_test_cases.map((tc) => {
                  const expanded = expandedCases.has(tc.index);
                  const panelId = `hidden-tc-panel-${activeQuestion.id}-${tc.index}`;
                  return (
                    <li
                      key={tc.index}
                      className={`rounded-lg border overflow-hidden ${
                        tc.valid ? 'border-border bg-surface' : 'border-warning/45 bg-warning/5'
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={panelId}
                        onClick={() => toggleCase(tc.index)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-medium text-text-main hover:bg-surface-hover/50 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          {expanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-text-muted shrink-0" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-text-muted shrink-0" aria-hidden="true" />
                          )}
                          <span>Hidden test case #{tc.index + 1}</span>
                          {!tc.valid && (
                            <span className="text-[11px] font-normal text-warning">
                              (invalid legacy entry)
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-text-muted whitespace-nowrap shrink-0">
                          {expanded ? 'Hide values' : 'Reveal values'}
                        </span>
                      </button>

                      {expanded && (
                        <div id={panelId} className="px-3.5 pb-3.5 pt-1 border-t border-border/60 space-y-3">
                          {tc.issue && (
                            <p className="text-xs text-warning">{tc.issue}</p>
                          )}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="space-y-1 min-w-0">
                              <span className="text-[11px] font-medium text-text-muted block">
                                Input
                              </span>
                              <WhitespaceBox
                                value={tc.input}
                                nullLabel="Unavailable / invalid value"
                              />
                            </div>
                            <div className="space-y-1 min-w-0">
                              <span className="text-[11px] font-medium text-text-muted block">
                                Expected output
                              </span>
                              <WhitespaceBox
                                value={tc.expected_output}
                                nullLabel="Unavailable / invalid value"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-border bg-surface flex items-center justify-end shrink-0">
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors whitespace-nowrap cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

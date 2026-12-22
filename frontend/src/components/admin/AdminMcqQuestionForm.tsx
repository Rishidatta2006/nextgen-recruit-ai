import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, X } from 'lucide-react';
import { codePointLength } from '../../lib/textMetrics';
import {
  isMcqDraftDirty,
  MAX_MCQ_OPTION_LENGTH,
  MAX_MCQ_QUESTION_TEXT_LENGTH,
  MAX_MCQ_SKILL_TAG_LENGTH,
  MAX_MCQ_TOPIC_LENGTH,
  MCQ_ANSWER_KEYS,
  validateMcqCreateDraft,
  type McqCreateDraft,
  type McqCreatePayload,
  type McqFieldErrors,
} from '../../types/adminMcq';

interface AdminMcqQuestionFormProps {
  draft: McqCreateDraft;
  fieldErrors: McqFieldErrors;
  submitting: boolean;
  uncertainLocked: boolean;
  uncertainMessage: string | null;
  refreshedAfterLock: boolean;
  refreshingList: boolean;
  openerRef: { current: HTMLElement | null };
  fallbackFocusRef: { current: HTMLElement | null };
  onChangeDraft: (next: McqCreateDraft) => void;
  onChangeFieldErrors: (next: McqFieldErrors) => void;
  onSubmit: (payload: McqCreatePayload, uncertainAcknowledged: boolean) => void;
  onClose: () => void;
  onRefreshList: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AdminMcqQuestionForm({
  draft,
  fieldErrors,
  submitting,
  uncertainLocked,
  uncertainMessage,
  refreshedAfterLock,
  refreshingList,
  openerRef,
  fallbackFocusRef,
  onChangeDraft,
  onChangeFieldErrors,
  onSubmit,
  onClose,
  onRefreshList,
}: AdminMcqQuestionFormProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const uncertainAlertRef = useRef<HTMLDivElement | null>(null);
  const prevUncertainLockedRef = useRef(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [ackChecked, setAckChecked] = useState(false);

  const effectiveAckChecked = uncertainLocked && refreshedAfterLock && ackChecked;
  const submitBlockedByUncertainty = uncertainLocked && !effectiveAckChecked;

  useEffect(() => {
    const wasLocked = prevUncertainLockedRef.current;
    prevUncertainLockedRef.current = uncertainLocked;
    if (uncertainLocked && !wasLocked && uncertainAlertRef.current) {
      uncertainAlertRef.current.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      uncertainAlertRef.current.focus({ preventScroll: true });
    }
  }, [uncertainLocked]);

  const requestClose = () => {
    if (submitting) return;
    // While locked with an uncertain submission, closing preserves the draft in memory
    // so the administrator can refresh and inspect the directory without false discard copy.
    if (!uncertainLocked && isMcqDraftDirty(draft) && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  useEffect(() => {
    const opener = openerRef.current;
    const fallback = fallbackFocusRef.current;
    const rafId = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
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
        if (!submitting) {
          event.preventDefault();
          if (confirmDiscard) {
            setConfirmDiscard(false);
          } else if (!uncertainLocked && isMcqDraftDirty(draft)) {
            setConfirmDiscard(true);
          } else {
            onClose();
          }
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
  }, [confirmDiscard, draft, onClose, submitting, uncertainLocked]);

  const updateField = <K extends keyof McqCreateDraft>(key: K, value: McqCreateDraft[K]) => {
    setConfirmDiscard(false);
    onChangeDraft({ ...draft, [key]: value });
    if (fieldErrors[key] || fieldErrors.form) {
      const next = { ...fieldErrors };
      delete next[key];
      delete next.form;
      onChangeFieldErrors(next);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || submitBlockedByUncertainty) return;
    const { errors, payload } = validateMcqCreateDraft(draft);
    if (!payload) {
      onChangeFieldErrors(errors);
      return;
    }
    onChangeFieldErrors({});
    const ackSnapshot = effectiveAckChecked;
    setAckChecked(false);
    onSubmit(payload, ackSnapshot);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          requestClose();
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
              Create MCQ question
            </h2>
            <p id={descId} className="text-xs text-text-muted leading-relaxed">
              Submitted questions always start in pending status and require a separate explicit approval before use. Only MCQ type is accepted.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={submitting}
            aria-label="Close create question dialog"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover disabled:opacity-50 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            {uncertainLocked && (
              <div
                ref={uncertainAlertRef}
                tabIndex={-1}
                role="alert"
                aria-live="assertive"
                className="rounded-lg border border-warning/50 bg-warning/5 p-3.5 text-xs text-text-main space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-warning" aria-hidden="true" />
                  <p className="leading-relaxed">
                    {uncertainMessage ||
                      'Previous creation outcome could not be confirmed. Refresh and review the question bank before submitting again.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAckChecked(false);
                      onRefreshList();
                    }}
                    disabled={submitting || refreshingList}
                    className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    {refreshingList ? 'Refreshing question bank...' : 'Refresh question bank'}
                  </button>
                  {!refreshedAfterLock && (
                    <span className="text-[11px] text-text-muted">
                      Refresh must succeed before you can unlock resubmission.
                    </span>
                  )}
                </div>
                <label
                  className={`flex items-start gap-2 rounded-md border border-border bg-surface/80 p-2.5 ${
                    refreshedAfterLock ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                  }`}
                >
                  <input
                    id="mcq-uncertain-ack"
                    type="checkbox"
                    checked={effectiveAckChecked}
                    disabled={!refreshedAfterLock || submitting}
                    onChange={(e) => setAckChecked(e.target.checked)}
                    className="mt-0.5 accent-primary shrink-0"
                  />
                  <span className="leading-relaxed">
                    I have refreshed and reviewed the MCQ question bank and confirmed this question was not already saved.
                  </span>
                </label>
              </div>
            )}

            {fieldErrors.form && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/5 px-3.5 py-2.5 text-xs text-danger"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{fieldErrors.form}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor="mcq-question-text" className="text-sm font-medium text-text-main">
                  Question text <span className="text-danger">*</span>
                </label>
                <span className="text-[11px] font-mono text-text-muted tabular-nums">
                  {codePointLength(draft.question_text)}/{MAX_MCQ_QUESTION_TEXT_LENGTH}
                </span>
              </div>
              <textarea
                id="mcq-question-text"
                name="question_text"
                rows={4}
                value={draft.question_text}
                disabled={submitting}
                aria-invalid={Boolean(fieldErrors.question_text)}
                aria-describedby={fieldErrors.question_text ? 'mcq-question-text-err' : undefined}
                onChange={(e) => updateField('question_text', e.target.value)}
                placeholder="Write the complete multiple-choice question..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary resize-y"
              />
              {fieldErrors.question_text && (
                <p id="mcq-question-text-err" role="alert" className="text-xs text-danger">
                  {fieldErrors.question_text}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5 min-w-0">
                <label htmlFor="mcq-skill-tag" className="text-sm font-medium text-text-main">
                  Skill tag <span className="text-danger">*</span>
                </label>
                <input
                  id="mcq-skill-tag"
                  name="skill_tag"
                  type="text"
                  value={draft.skill_tag}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.skill_tag)}
                  aria-describedby={fieldErrors.skill_tag ? 'mcq-skill-tag-err' : undefined}
                  onChange={(e) => updateField('skill_tag', e.target.value)}
                  placeholder="e.g. SQL"
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
                />
                <div className="flex justify-between gap-2">
                  {fieldErrors.skill_tag ? (
                    <p id="mcq-skill-tag-err" role="alert" className="text-xs text-danger">
                      {fieldErrors.skill_tag}
                    </p>
                  ) : (
                    <span />
                  )}
                  <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                    {codePointLength(draft.skill_tag)}/{MAX_MCQ_SKILL_TAG_LENGTH}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label htmlFor="mcq-topic" className="text-sm font-medium text-text-main">
                  Topic <span className="text-xs font-normal text-text-muted">(optional)</span>
                </label>
                <input
                  id="mcq-topic"
                  name="topic"
                  type="text"
                  value={draft.topic}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.topic)}
                  aria-describedby={fieldErrors.topic ? 'mcq-topic-err' : undefined}
                  onChange={(e) => updateField('topic', e.target.value)}
                  placeholder="e.g. Indexing"
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
                />
                <div className="flex justify-between gap-2">
                  {fieldErrors.topic ? (
                    <p id="mcq-topic-err" role="alert" className="text-xs text-danger">
                      {fieldErrors.topic}
                    </p>
                  ) : (
                    <span />
                  )}
                  <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                    {codePointLength(draft.topic)}/{MAX_MCQ_TOPIC_LENGTH}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label htmlFor="mcq-difficulty" className="text-sm font-medium text-text-main">
                  Difficulty <span className="text-danger">*</span>
                </label>
                <div className="relative w-full min-w-0">
                  <select
                    id="mcq-difficulty"
                    name="difficulty_level"
                    value={draft.difficulty_level}
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.difficulty_level)}
                    aria-describedby={fieldErrors.difficulty_level ? 'mcq-diff-err' : undefined}
                    onChange={(e) => updateField('difficulty_level', e.target.value)}
                    className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                  <ChevronDown
                    className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                </div>
                {fieldErrors.difficulty_level && (
                  <p id="mcq-diff-err" role="alert" className="text-xs text-danger">
                    {fieldErrors.difficulty_level}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-sm font-medium text-text-main">
                Answer options <span className="text-danger">*</span>
                <span className="block text-xs font-normal text-text-muted">
                  All four options are required and must be distinct after trimming and Unicode case-folding (server Python validation is authoritative).
                </span>
              </div>

              {(['A', 'B', 'C', 'D'] as const).map((key) => {
                const fieldKey = `option_${key.toLowerCase()}` as
                  | 'option_a'
                  | 'option_b'
                  | 'option_c'
                  | 'option_d';
                const err = fieldErrors[fieldKey];
                const errId = `mcq-${fieldKey}-err`;
                return (
                  <div key={key} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor={`mcq-${fieldKey}`}
                        className="text-xs font-medium text-text-main"
                      >
                        Option {key}
                      </label>
                      <span className="text-[11px] font-mono text-text-muted tabular-nums">
                        {codePointLength(draft[fieldKey])}/{MAX_MCQ_OPTION_LENGTH}
                      </span>
                    </div>
                    <textarea
                      id={`mcq-${fieldKey}`}
                      name={fieldKey}
                      rows={2}
                      value={draft[fieldKey]}
                      disabled={submitting}
                      aria-invalid={Boolean(err)}
                      aria-describedby={err ? errId : undefined}
                      onChange={(e) => updateField(fieldKey, e.target.value)}
                      placeholder={`Enter option ${key}...`}
                      className="w-full px-3 py-2 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary resize-y"
                    />
                    {err && (
                      <p id={errId} role="alert" className="text-xs text-danger">
                        {err}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <fieldset
              className="rounded-lg border border-border bg-surface-subtle/50 p-4 space-y-2.5"
              aria-describedby={fieldErrors.correct_answer ? 'mcq-correct-err' : undefined}
            >
              <legend className="px-1 text-sm font-medium text-text-main">
                Correct answer key <span className="text-danger">*</span>
              </legend>
              <p className="text-xs text-text-muted">
                Select exactly one option key. Draft content is kept in memory only and never stored in browser storage.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                {MCQ_ANSWER_KEYS.map((key) => {
                  const selected = draft.correct_answer.toUpperCase() === key;
                  return (
                    <label
                      key={key}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer transition-colors ${
                        selected
                          ? 'border-primary bg-primary/10 text-text-main font-semibold'
                          : 'border-border bg-surface text-text-muted hover:bg-surface-hover'
                      }`}
                    >
                      <input
                        type="radio"
                        name="correct_answer"
                        value={key}
                        checked={selected}
                        disabled={submitting}
                        onChange={() => updateField('correct_answer', key)}
                        className="accent-primary"
                      />
                      <span>Option {key}</span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.correct_answer && (
                <p id="mcq-correct-err" role="alert" className="text-xs text-danger">
                  {fieldErrors.correct_answer}
                </p>
              )}
            </fieldset>

            {confirmDiscard && (
              <div
                role="alert"
                className="rounded-lg border border-warning/40 bg-warning/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-text-main"
              >
                <span>Discard this unsaved question draft?</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="h-8 px-3 rounded-lg border border-border bg-surface font-medium text-text-main hover:bg-surface-hover whitespace-nowrap cursor-pointer"
                  >
                    Keep editing
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="h-8 px-3 rounded-lg bg-danger text-white font-semibold hover:opacity-90 whitespace-nowrap cursor-pointer"
                  >
                    Discard draft
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-border bg-surface flex flex-wrap items-center justify-end gap-2.5 shrink-0">
            <button
              ref={cancelBtnRef}
              type="button"
              onClick={requestClose}
              disabled={submitting}
              className="h-10 px-4 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || submitBlockedByUncertainty}
              className="h-10 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Create pending question'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import {
  codePointLength,
  CODING_DIFFICULTY_VALUES,
  CODING_LANGUAGE_LABELS,
  createDraftTestCase,
  isCodingDraftDirty,
  MAX_CODING_CONSTRAINTS_LENGTH,
  MAX_CODING_DESCRIPTION_LENGTH,
  MAX_CODING_FORMAT_LENGTH,
  MAX_CODING_SAMPLE_LENGTH,
  MAX_CODING_TITLE_LENGTH,
  MAX_HIDDEN_TEST_CASES,
  MAX_HIDDEN_TEST_CASES_JSON_BYTES,
  MAX_TEST_CASE_FIELD_LENGTH,
  MAX_TIME_LIMIT_SECONDS,
  MIN_TIME_LIMIT_SECONDS,
  SUPPORTED_CODING_LANGUAGES,
  utf8JsonByteLength,
  validateCodingCreateDraft,
  type CodingCreateDraft,
  type CodingCreatePayload,
  type CodingFieldErrors,
} from '../../types/adminCoding';

interface AdminCodingQuestionFormProps {
  draft: CodingCreateDraft;
  fieldErrors: CodingFieldErrors;
  submitting: boolean;
  uncertainLocked: boolean;
  uncertainMessage: string | null;
  refreshedAfterLock: boolean;
  refreshingList: boolean;
  openerRef: { current: HTMLElement | null };
  fallbackFocusRef: { current: HTMLElement | null };
  onChangeDraft: (next: CodingCreateDraft) => void;
  onChangeFieldErrors: (next: CodingFieldErrors) => void;
  onSubmit: (payload: CodingCreatePayload, uncertainAcknowledged: boolean) => void;
  onClose: () => void;
  onRefreshList: () => void;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AdminCodingQuestionForm({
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
}: AdminCodingQuestionFormProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const uncertainAlertRef = useRef<HTMLDivElement | null>(null);
  const prevUncertainLockedRef = useRef(false);
  const addCaseBtnRef = useRef<HTMLButtonElement | null>(null);
  const caseInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  const caseRemoveRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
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

  const testCaseByteSize = useMemo(
    () =>
      utf8JsonByteLength(
        draft.hidden_test_cases.map((tc) => ({
          input: tc.input,
          expected_output: tc.expected_output,
        }))
      ),
    [draft.hidden_test_cases]
  );

  const requestClose = () => {
    if (submitting) return;
    // While locked with an uncertain submission, closing preserves the draft in memory
    // so the administrator can refresh and inspect the directory without false discard copy.
    if (!uncertainLocked && isCodingDraftDirty(draft) && !confirmDiscard) {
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
          } else if (!uncertainLocked && isCodingDraftDirty(draft)) {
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

  const clearFieldError = (key: keyof CodingFieldErrors) => {
    if (fieldErrors[key] || fieldErrors.form) {
      const next = { ...fieldErrors };
      delete next[key];
      delete next.form;
      onChangeFieldErrors(next);
    }
  };

  const updateField = <K extends keyof CodingCreateDraft>(key: K, value: CodingCreateDraft[K]) => {
    setConfirmDiscard(false);
    onChangeDraft({ ...draft, [key]: value });
    if (key in fieldErrors || fieldErrors.form) {
      clearFieldError(key as keyof CodingFieldErrors);
    }
  };

  const toggleLanguage = (lang: string) => {
    if (submitting) return;
    setConfirmDiscard(false);
    const exists = draft.allowed_languages.includes(lang);
    const nextLangs = exists
      ? draft.allowed_languages.filter((l) => l !== lang)
      : SUPPORTED_CODING_LANGUAGES.filter(
          (l) => l === lang || draft.allowed_languages.includes(l)
        );
    onChangeDraft({ ...draft, allowed_languages: [...nextLangs] });
    clearFieldError('allowed_languages');
  };

  const handleAddTestCase = () => {
    if (submitting || draft.hidden_test_cases.length >= MAX_HIDDEN_TEST_CASES) return;
    setConfirmDiscard(false);
    const created = createDraftTestCase('', '');
    onChangeDraft({
      ...draft,
      hidden_test_cases: [...draft.hidden_test_cases, created],
    });
    if (fieldErrors.hidden_test_cases || fieldErrors.form) {
      clearFieldError('hidden_test_cases');
    }
    window.requestAnimationFrame(() => {
      caseInputRefs.current.get(created.draftId)?.focus();
    });
  };

  const handleRemoveTestCase = (draftId: string, index: number) => {
    if (submitting) return;
    setConfirmDiscard(false);
    const remaining = draft.hidden_test_cases.filter((tc) => tc.draftId !== draftId);
    onChangeDraft({ ...draft, hidden_test_cases: remaining });

    if (fieldErrors.hidden_test_cases || fieldErrors.test_cases || fieldErrors.form) {
      const next: CodingFieldErrors = { ...fieldErrors };
      delete next.hidden_test_cases;
      delete next.form;
      if (next.test_cases) {
        const nextCases = { ...next.test_cases };
        delete nextCases[draftId];
        if (Object.keys(nextCases).length === 0) {
          delete next.test_cases;
        } else {
          next.test_cases = nextCases;
        }
      }
      onChangeFieldErrors(next);
    }

    const focusTargetDraftId =
      remaining.length === 0
        ? null
        : remaining[Math.min(index, remaining.length - 1)].draftId;

    window.requestAnimationFrame(() => {
      if (focusTargetDraftId) {
        caseRemoveRefs.current.get(focusTargetDraftId)?.focus();
      } else {
        addCaseBtnRef.current?.focus();
      }
    });
  };

  const updateTestCase = (
    draftId: string,
    field: 'input' | 'expected_output',
    value: string
  ) => {
    setConfirmDiscard(false);
    const nextCases = draft.hidden_test_cases.map((tc) =>
      tc.draftId === draftId ? { ...tc, [field]: value } : tc
    );
    onChangeDraft({ ...draft, hidden_test_cases: nextCases });

    if (fieldErrors.hidden_test_cases || fieldErrors.test_cases || fieldErrors.form) {
      const nextErrors: CodingFieldErrors = { ...fieldErrors };
      delete nextErrors.hidden_test_cases;
      delete nextErrors.form;
      if (nextErrors.test_cases) {
        // Clear duplicate/conflict row errors across cases because editing one input can resolve another's conflict.
        const cleanedCases: NonNullable<CodingFieldErrors['test_cases']> = {};
        for (const [k, rowErr] of Object.entries(nextErrors.test_cases)) {
          const updated = { ...rowErr };
          delete updated.row;
          if (k === draftId) delete updated[field];
          if (updated.input || updated.expected_output || updated.row) {
            cleanedCases[k] = updated;
          }
        }
        if (Object.keys(cleanedCases).length > 0) {
          nextErrors.test_cases = cleanedCases;
        } else {
          delete nextErrors.test_cases;
        }
      }
      onChangeFieldErrors(nextErrors);
    }
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || submitBlockedByUncertainty) return;
    const { errors, payload } = validateCodingCreateDraft(draft);
    if (!payload) {
      onChangeFieldErrors(errors);
      return;
    }
    onChangeFieldErrors({});
    const ackSnapshot = effectiveAckChecked;
    setAckChecked(false);
    onSubmit(payload, ackSnapshot);
  };

  const difficultyLabels: Record<string, string> = {
    easy: 'Easy',
    medium: 'Medium',
    hard: 'Hard',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/55 backdrop-blur-[1px]"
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
        className="w-full max-w-3xl max-h-[92vh] flex flex-col bg-surface border border-border rounded-xl text-text-main shadow-lg overflow-hidden"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-border flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-0.5 min-w-0">
            <h2 id={titleId} className="text-lg font-bold tracking-tight text-text-main">
              Create coding question
            </h2>
            <p id={descId} className="text-xs text-text-muted leading-relaxed">
              Saved directly to the coding question bank without an approval step or automated code execution. Existing records cannot be edited or deleted once stored.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            disabled={submitting}
            aria-label="Close create coding question dialog"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover disabled:opacity-50 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="p-5 sm:p-6 space-y-6 overflow-y-auto flex-1">
            {uncertainLocked && (
              <div
                ref={uncertainAlertRef}
                tabIndex={-1}
                role="alert"
                aria-live="assertive"
                className="rounded-lg border border-warning/50 bg-warning/5 p-4 text-xs text-text-main space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-warning" aria-hidden="true" />
                  <p className="leading-relaxed">
                    {uncertainMessage ||
                      'Previous creation outcome could not be confirmed. Refresh and review the directory before submitting again.'}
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
                    {refreshingList ? 'Refreshing directory...' : 'Refresh directory'}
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
                    id="coding-uncertain-ack"
                    type="checkbox"
                    checked={effectiveAckChecked}
                    disabled={!refreshedAfterLock || submitting}
                    onChange={(e) => setAckChecked(e.target.checked)}
                    className="mt-0.5 accent-primary shrink-0"
                  />
                  <span className="leading-relaxed">
                    I have refreshed and reviewed the coding question directory and confirmed this question was not already saved.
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

            {/* Question details */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-text-main border-b border-border pb-2 w-full">
                Question details
              </legend>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-1.5 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="coding-title" className="text-sm font-medium text-text-main">
                      Title <span className="text-danger">*</span>
                    </label>
                    <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                      {codePointLength(draft.title)}/{MAX_CODING_TITLE_LENGTH}
                    </span>
                  </div>
                  <input
                    id="coding-title"
                    name="title"
                    type="text"
                    value={draft.title}
                    disabled={submitting}
                    aria-invalid={Boolean(fieldErrors.title)}
                    aria-describedby={fieldErrors.title ? 'coding-title-err' : undefined}
                    onChange={(e) => updateField('title', e.target.value)}
                    placeholder="e.g. Sum of distinct pairs"
                    className="w-full h-10 px-3 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary"
                  />
                  {fieldErrors.title && (
                    <p id="coding-title-err" role="alert" className="text-xs text-danger">
                      {fieldErrors.title}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 min-w-0">
                  <label htmlFor="coding-difficulty" className="text-sm font-medium text-text-main">
                    Difficulty <span className="text-danger">*</span>
                  </label>
                  <div className="relative w-full min-w-0">
                    <select
                      id="coding-difficulty"
                      name="difficulty"
                      value={draft.difficulty}
                      disabled={submitting}
                      aria-invalid={Boolean(fieldErrors.difficulty)}
                      aria-describedby={fieldErrors.difficulty ? 'coding-difficulty-err' : undefined}
                      onChange={(e) => updateField('difficulty', e.target.value)}
                      className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                    >
                      {CODING_DIFFICULTY_VALUES.map((diff) => (
                        <option key={diff} value={diff}>
                          {difficultyLabels[diff]}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                  </div>
                  {fieldErrors.difficulty && (
                    <p id="coding-difficulty-err" role="alert" className="text-xs text-danger">
                      {fieldErrors.difficulty}
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="coding-description" className="text-sm font-medium text-text-main">
                    Description <span className="text-danger">*</span>
                  </label>
                  <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                    {codePointLength(draft.description)}/{MAX_CODING_DESCRIPTION_LENGTH}
                  </span>
                </div>
                <textarea
                  id="coding-description"
                  name="description"
                  rows={5}
                  value={draft.description}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.description)}
                  aria-describedby={fieldErrors.description ? 'coding-description-err' : undefined}
                  onChange={(e) => updateField('description', e.target.value)}
                  placeholder="Describe the problem statement and edge cases clearly..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary resize-y"
                />
                {fieldErrors.description && (
                  <p id="coding-description-err" role="alert" className="text-xs text-danger">
                    {fieldErrors.description}
                  </p>
                )}
              </div>
            </fieldset>

            {/* Programming languages */}
            <fieldset
              className="space-y-3"
              aria-describedby={
                fieldErrors.allowed_languages ? 'coding-langs-err' : 'coding-langs-hint'
              }
            >
              <legend className="text-sm font-semibold text-text-main border-b border-border pb-2 w-full">
                Programming languages <span className="text-danger">*</span>
              </legend>
              <p id="coding-langs-hint" className="text-xs text-text-muted leading-relaxed">
                Select at least one canonical backend language. Legacy language CSV is derived automatically from this selection to avoid contradictions.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {SUPPORTED_CODING_LANGUAGES.map((lang) => {
                  const checked = draft.allowed_languages.includes(lang);
                  return (
                    <label
                      key={lang}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer transition-colors min-w-0 ${
                        checked
                          ? 'border-primary bg-primary/10 text-text-main font-medium'
                          : 'border-border bg-surface text-text-muted hover:bg-surface-hover'
                      }`}
                    >
                      <input
                        type="checkbox"
                        name="allowed_languages"
                        value={lang}
                        checked={checked}
                        disabled={submitting}
                        onChange={() => toggleLanguage(lang)}
                        className="accent-primary shrink-0"
                      />
                      <span className="truncate">{CODING_LANGUAGE_LABELS[lang]}</span>
                    </label>
                  );
                })}
              </div>
              {fieldErrors.allowed_languages && (
                <p id="coding-langs-err" role="alert" className="text-xs text-danger">
                  {fieldErrors.allowed_languages}
                </p>
              )}
            </fieldset>

            {/* Input / output specification */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-text-main border-b border-border pb-2 w-full">
                Input and output specification
              </legend>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="coding-input-format" className="text-sm font-medium text-text-main">
                    Input format <span className="text-xs font-normal text-text-muted">(optional)</span>
                  </label>
                  <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                    {codePointLength(draft.input_format)}/{MAX_CODING_FORMAT_LENGTH}
                  </span>
                </div>
                <textarea
                  id="coding-input-format"
                  name="input_format"
                  rows={2}
                  value={draft.input_format}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.input_format)}
                  aria-describedby={fieldErrors.input_format ? 'coding-input-format-err' : undefined}
                  onChange={(e) => updateField('input_format', e.target.value)}
                  placeholder="Describe standard input structure..."
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary resize-y"
                />
                {fieldErrors.input_format && (
                  <p id="coding-input-format-err" role="alert" className="text-xs text-danger">
                    {fieldErrors.input_format}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="coding-output-format" className="text-sm font-medium text-text-main">
                    Output format <span className="text-xs font-normal text-text-muted">(optional)</span>
                  </label>
                  <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                    {codePointLength(draft.output_format)}/{MAX_CODING_FORMAT_LENGTH}
                  </span>
                </div>
                <textarea
                  id="coding-output-format"
                  name="output_format"
                  rows={2}
                  value={draft.output_format}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.output_format)}
                  aria-describedby={fieldErrors.output_format ? 'coding-output-format-err' : undefined}
                  onChange={(e) => updateField('output_format', e.target.value)}
                  placeholder="Describe expected output format..."
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary resize-y"
                />
                {fieldErrors.output_format && (
                  <p id="coding-output-format-err" role="alert" className="text-xs text-danger">
                    {fieldErrors.output_format}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor="coding-constraints" className="text-sm font-medium text-text-main">
                    Constraints <span className="text-xs font-normal text-text-muted">(optional)</span>
                  </label>
                  <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                    {codePointLength(draft.constraints)}/{MAX_CODING_CONSTRAINTS_LENGTH}
                  </span>
                </div>
                <textarea
                  id="coding-constraints"
                  name="constraints"
                  rows={2}
                  value={draft.constraints}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.constraints)}
                  aria-describedby={fieldErrors.constraints ? 'coding-constraints-err' : undefined}
                  onChange={(e) => updateField('constraints', e.target.value)}
                  placeholder="e.g. 1 ≤ n ≤ 100,000"
                  className="w-full px-3 py-2 rounded-lg bg-bg border border-border text-sm text-text-main focus:border-primary resize-y"
                />
                {fieldErrors.constraints && (
                  <p id="coding-constraints-err" role="alert" className="text-xs text-danger">
                    {fieldErrors.constraints}
                  </p>
                )}
              </div>
            </fieldset>

            {/* Sample case */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-text-main border-b border-border pb-2 w-full">
                Sample case
              </legend>
              <p className="text-xs text-text-muted leading-relaxed">
                Leading spaces, trailing spaces, blank lines, and empty strings are preserved verbatim. Per the HTML textarea standard, browsers normalize CRLF line endings to LF; samples are never executed here.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="coding-sample-input" className="text-sm font-medium text-text-main">
                      Sample input
                    </label>
                    <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                      {codePointLength(draft.sample_input)}/{MAX_CODING_SAMPLE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="coding-sample-input"
                    name="sample_input"
                    rows={3}
                    value={draft.sample_input}
                    disabled={submitting}
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.sample_input)}
                    aria-describedby={fieldErrors.sample_input ? 'coding-sample-input-err' : undefined}
                    onChange={(e) => updateField('sample_input', e.target.value)}
                    placeholder="Empty string permitted"
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-mono text-xs text-text-main focus:border-primary resize-y"
                  />
                  {fieldErrors.sample_input && (
                    <p id="coding-sample-input-err" role="alert" className="text-xs text-danger">
                      {fieldErrors.sample_input}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor="coding-sample-output" className="text-sm font-medium text-text-main">
                      Sample output
                    </label>
                    <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                      {codePointLength(draft.sample_output)}/{MAX_CODING_SAMPLE_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="coding-sample-output"
                    name="sample_output"
                    rows={3}
                    value={draft.sample_output}
                    disabled={submitting}
                    spellCheck={false}
                    aria-invalid={Boolean(fieldErrors.sample_output)}
                    aria-describedby={fieldErrors.sample_output ? 'coding-sample-output-err' : undefined}
                    onChange={(e) => updateField('sample_output', e.target.value)}
                    placeholder="Empty string permitted"
                    className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-mono text-xs text-text-main focus:border-primary resize-y"
                  />
                  {fieldErrors.sample_output && (
                    <p id="coding-sample-output-err" role="alert" className="text-xs text-danger">
                      {fieldErrors.sample_output}
                    </p>
                  )}
                </div>
              </div>
            </fieldset>

            {/* Hidden test cases */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-text-main border-b border-border pb-2 w-full">
                Hidden test cases
              </legend>

              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <p className="text-text-muted leading-relaxed">
                  Exact whitespace is preserved and compared without trimming. Drafts stay in memory only and are never saved to browser storage.
                </p>
                <div className="flex items-center gap-3 font-mono text-[11px] text-text-muted tabular-nums shrink-0">
                  <span>
                    {draft.hidden_test_cases.length}/{MAX_HIDDEN_TEST_CASES} cases
                  </span>
                  <span
                    className={
                      testCaseByteSize > MAX_HIDDEN_TEST_CASES_JSON_BYTES
                        ? 'text-danger font-semibold'
                        : ''
                    }
                  >
                    {testCaseByteSize}/{MAX_HIDDEN_TEST_CASES_JSON_BYTES} bytes
                  </span>
                </div>
              </div>

              {draft.hidden_test_cases.length === 0 && (
                <div
                  role="status"
                  className="rounded-lg border border-warning/45 bg-warning/5 px-3.5 py-2.5 text-xs text-text-main leading-relaxed"
                >
                  The backend currently permits storing 0 hidden test cases, but this question has not been established as usable for assessment execution. Minimum usable test-case requirements will be reviewed before Stage 9.
                </div>
              )}

              {fieldErrors.hidden_test_cases && (
                <p role="alert" className="text-xs text-danger">
                  {fieldErrors.hidden_test_cases}
                </p>
              )}

              <div className="space-y-3">
                {draft.hidden_test_cases.map((tc, index) => {
                  const rowErr = fieldErrors.test_cases?.[tc.draftId];
                  const inputId = `coding-tc-in-${tc.draftId}`;
                  const outId = `coding-tc-out-${tc.draftId}`;
                  const inErrId = `${inputId}-err`;
                  const outErrId = `${outId}-err`;
                  const rowErrId = `coding-tc-row-${tc.draftId}-err`;
                  return (
                    <div
                      key={tc.draftId}
                      className={`rounded-lg border p-3.5 space-y-3 ${
                        rowErr?.row ? 'border-danger/50 bg-danger/5' : 'border-border bg-surface-subtle/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-text-main">
                          Hidden test case #{index + 1}
                        </span>
                        <button
                          ref={(el) => {
                            if (el) caseRemoveRefs.current.set(tc.draftId, el);
                            else caseRemoveRefs.current.delete(tc.draftId);
                          }}
                          type="button"
                          onClick={() => handleRemoveTestCase(tc.draftId, index)}
                          disabled={submitting}
                          aria-label={`Remove hidden test case #${index + 1}`}
                          className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-border bg-surface text-[11px] font-medium text-danger hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>

                      {rowErr?.row && (
                        <p id={rowErrId} role="alert" className="text-xs text-danger">
                          {rowErr.row}
                        </p>
                      )}

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <label htmlFor={inputId} className="text-xs font-medium text-text-main">
                              Input
                            </label>
                            <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                              {codePointLength(tc.input)}/{MAX_TEST_CASE_FIELD_LENGTH}
                            </span>
                          </div>
                          <textarea
                            ref={(el) => {
                              if (el) caseInputRefs.current.set(tc.draftId, el);
                              else caseInputRefs.current.delete(tc.draftId);
                            }}
                            id={inputId}
                            rows={2}
                            value={tc.input}
                            disabled={submitting}
                            spellCheck={false}
                            aria-invalid={Boolean(rowErr?.input || rowErr?.row)}
                            aria-describedby={
                              [rowErr?.input ? inErrId : '', rowErr?.row ? rowErrId : '']
                                .filter(Boolean)
                                .join(' ') || undefined
                            }
                            onChange={(e) => updateTestCase(tc.draftId, 'input', e.target.value)}
                            placeholder="Exact stdin value"
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-mono text-xs text-text-main focus:border-primary resize-y"
                          />
                          {rowErr?.input && (
                            <p id={inErrId} role="alert" className="text-xs text-danger">
                              {rowErr.input}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <label htmlFor={outId} className="text-xs font-medium text-text-main">
                              Expected output
                            </label>
                            <span className="text-[11px] font-mono text-text-muted tabular-nums shrink-0">
                              {codePointLength(tc.expected_output)}/{MAX_TEST_CASE_FIELD_LENGTH}
                            </span>
                          </div>
                          <textarea
                            id={outId}
                            rows={2}
                            value={tc.expected_output}
                            disabled={submitting}
                            spellCheck={false}
                            aria-invalid={Boolean(rowErr?.expected_output || rowErr?.row)}
                            aria-describedby={
                              [rowErr?.expected_output ? outErrId : '', rowErr?.row ? rowErrId : '']
                                .filter(Boolean)
                                .join(' ') || undefined
                            }
                            onChange={(e) =>
                              updateTestCase(tc.draftId, 'expected_output', e.target.value)
                            }
                            placeholder="Exact expected stdout"
                            className="w-full px-3 py-2 rounded-lg bg-bg border border-border font-mono text-xs text-text-main focus:border-primary resize-y"
                          />
                          {rowErr?.expected_output && (
                            <p id={outErrId} role="alert" className="text-xs text-danger">
                              {rowErr.expected_output}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                ref={addCaseBtnRef}
                type="button"
                onClick={handleAddTestCase}
                disabled={submitting || draft.hidden_test_cases.length >= MAX_HIDDEN_TEST_CASES}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Add test case</span>
              </button>
            </fieldset>

            {/* Execution settings */}
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold text-text-main border-b border-border pb-2 w-full">
                Execution settings
              </legend>
              <div className="max-w-xs space-y-1.5">
                <label htmlFor="coding-time-limit" className="text-sm font-medium text-text-main">
                  Time limit (seconds) <span className="text-danger">*</span>
                </label>
                <input
                  id="coding-time-limit"
                  name="time_limit"
                  type="text"
                  inputMode="decimal"
                  value={draft.time_limit}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldErrors.time_limit)}
                  aria-describedby={
                    fieldErrors.time_limit ? 'coding-time-limit-err' : 'coding-time-limit-hint'
                  }
                  onChange={(e) => updateField('time_limit', e.target.value)}
                  placeholder="1.0"
                  className="w-full h-10 px-3 rounded-lg bg-bg border border-border font-mono text-sm text-text-main focus:border-primary"
                />
                <p id="coding-time-limit-hint" className="text-[11px] text-text-muted leading-relaxed">
                  Finite value between {MIN_TIME_LIMIT_SECONDS} and {MAX_TIME_LIMIT_SECONDS} seconds. Compatibility with the execution service has not been verified in this stage; no memory limit is supported by the schema.
                </p>
                {fieldErrors.time_limit && (
                  <p id="coding-time-limit-err" role="alert" className="text-xs text-danger">
                    {fieldErrors.time_limit}
                  </p>
                )}
              </div>
            </fieldset>

            {confirmDiscard && (
              <div
                role="alert"
                className="rounded-lg border border-warning/40 bg-warning/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-text-main"
              >
                <span>Discard this unsaved coding question draft?</span>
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

          <div className="px-5 sm:px-6 py-4 border-t border-border bg-surface flex flex-wrap items-center justify-end gap-2.5 shrink-0">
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
              {submitting ? 'Saving...' : 'Create coding question'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

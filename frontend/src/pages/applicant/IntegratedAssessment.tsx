import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Code2,
  Play,
  RefreshCw,
  Send,
} from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import {
  extractAssessmentError,
  fetchExamSession,
  fetchNextCodingQuestion,
  runExamCode,
  startExamSession,
  submitExamCode,
  submitExamMcq,
} from '../../services/assessmentService';
import {
  buildMcqSubmitAnswers,
  createSubmissionLock,
  formatRemainingDuration,
  formatUtcDateTime,
  getRemainingDeadlineMs,
  parsePositiveRouteId,
  VALID_MCQ_ANSWERS,
  type AssessmentApiError,
  type CodingQuestionData,
  type ExamCodeSubmitData,
  type ExamQuestionItem,
  type ExamResultData,
  type McqChoice,
  type RunCodeResultData,
} from '../../types/assessment';

type ViewMode =
  | 'loading'
  | 'instructions'
  | 'mcq'
  | 'coding'
  | 'completed'
  | 'expired'
  | 'disabled'
  | 'unavailable'
  | 'error';

const OPTION_FIELD_MAP: Record<McqChoice, keyof ExamQuestionItem> = {
  A: 'option_a',
  B: 'option_b',
  C: 'option_c',
  D: 'option_d',
};

const LANGUAGE_LABELS: Record<string, string> = {
  python: 'Python',
  java: 'Java',
  cpp: 'C++',
  javascript: 'JavaScript',
  c: 'C',
};

export function LiveIntegratedAssessment() {
  const { applicationId } = useParams();
  const { user } = useAuth();
  const parsedAppId = parsePositiveRouteId(applicationId);

  const [mode, setMode] = useState<ViewMode>(parsedAppId === null ? 'error' : 'loading');
  const [fatalError, setFatalError] = useState<AssessmentApiError | null>(() =>
    parsedAppId === null
      ? {
          kind: 'validation',
          status: 400,
          message: 'Invalid application identifier.',
        }
      : null
  );
  const [actionError, setActionError] = useState<AssessmentApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Shared session state
  const [examId, setExamId] = useState<number | null>(null);
  const [hasCodingPhase, setHasCodingPhase] = useState(false);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // MCQ phase state (preserved across recoverable failures)
  const [questions, setQuestions] = useState<ExamQuestionItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<number, McqChoice | undefined>>({});
  const [confirmingMcqSubmit, setConfirmingMcqSubmit] = useState(false);
  const [mcqResult, setMcqResult] = useState<ExamResultData | null>(null);

  // Coding phase state (preserved across recoverable failures)
  const [codingQuestion, setCodingQuestion] = useState<CodingQuestionData | null>(null);
  const [codingLoading, setCodingLoading] = useState(false);
  const [codingLoadError, setCodingLoadError] = useState<AssessmentApiError | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState('');
  const [code, setCode] = useState('');
  const [customInput, setCustomInput] = useState('');
  const [runResult, setRunResult] = useState<RunCodeResultData | null>(null);
  const [confirmingCodeSubmit, setConfirmingCodeSubmit] = useState(false);
  const [codeResult, setCodeResult] = useState<ExamCodeSubmitData | null>(null);

  // Single-flight mutation locks (no double submissions, no auto-retries)
  const [busyAction, setBusyAction] = useState<'start' | 'mcq_submit' | 'run' | 'code_submit' | null>(null);
  const startLockRef = useRef(createSubmissionLock());
  const mcqSubmitLockRef = useRef(createSubmissionLock());
  const runLockRef = useRef(createSubmissionLock());
  const codeSubmitLockRef = useRef(createSubmissionLock());
  const requestIdRef = useRef(0);

  const loadCodingQuestion = useCallback(async (targetExamId: number, signal?: AbortSignal) => {
    setCodingLoading(true);
    setCodingLoadError(null);
    setActionError(null);
    try {
      const q = await fetchNextCodingQuestion(targetExamId, signal);
      if (signal?.aborted) return;
      setCodingQuestion(q);
      setSelectedLanguage((prev) =>
        prev && q.allowed_languages.includes(prev) ? prev : q.allowed_languages[0] ?? ''
      );
      setMode('coding');
    } catch (err) {
      if (signal?.aborted) return;
      const parsed = extractAssessmentError(err);
      if (parsed.kind === 'expired') {
        setMode('expired');
        setFatalError(parsed);
      } else if (parsed.kind === 'not_found') {
        setMode('completed');
      } else if (parsed.kind === 'disabled') {
        setMode('disabled');
        setFatalError(parsed);
      } else {
        setCodingLoadError(parsed);
        setMode('coding');
      }
    } finally {
      if (!signal?.aborted) {
        setCodingLoading(false);
      }
    }
  }, []);

  const loadSession = useCallback(
    async (signal?: AbortSignal) => {
      if (parsedAppId === null) {
        setMode('error');
        setFatalError({
          kind: 'validation',
          status: 400,
          message: 'Invalid application identifier.',
        });
        return;
      }

      const reqId = (requestIdRef.current += 1);
      setMode('loading');
      setFatalError(null);
      setActionError(null);
      setNotice(null);

      try {
        const session = await fetchExamSession(parsedAppId, signal);
        if (signal?.aborted || requestIdRef.current !== reqId) return;

        setExamId(session.exam_id);
        setHasCodingPhase(session.has_coding_phase);
        setExpiresAt(session.expires_at);
        setNowMs(Date.now());
        if (session.mcq_result) {
          setMcqResult({
            exam_id: session.exam_id,
            score: session.mcq_result.score,
            total_questions: session.mcq_result.total_questions,
            percentage: session.mcq_result.percentage,
            status: session.mcq_result.status,
            shortlisted: false,
            assessment_phase: session.assessment_phase,
            message: null,
          });
        } else {
          setMcqResult(null);
        }

        if (session.status === 'expired') {
          setMode('expired');
          return;
        }
        if (session.status === 'submitted' || session.assessment_phase === 'completed') {
          setMode('completed');
          return;
        }
        if (session.assessment_phase === 'coding') {
          await loadCodingQuestion(session.exam_id, signal);
          return;
        }
        setQuestions(session.questions);
        setCurrentIndex(0);
        setMode('mcq');
      } catch (err) {
        if (signal?.aborted || requestIdRef.current !== reqId) return;
        const parsed = extractAssessmentError(err);
        if (parsed.kind === 'not_found' && parsed.message.toLowerCase().includes('no exam session')) {
          setMode('instructions');
        } else if (parsed.kind === 'disabled') {
          setMode('disabled');
          setFatalError(parsed);
        } else if (parsed.kind === 'unavailable') {
          setMode('unavailable');
          setFatalError(parsed);
        } else if (parsed.kind === 'expired') {
          setMode('expired');
          setFatalError(parsed);
        } else {
          setMode('error');
          setFatalError(parsed);
        }
      }
    },
    [loadCodingQuestion, parsedAppId]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      setExamId(null);
      setQuestions([]);
      setAnswers({});
      setMcqResult(null);
      setCodingQuestion(null);
      setCodeResult(null);
      setRunResult(null);
      void loadSession(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [loadSession, user?.user_id]);

  // Server-authoritative countdown ticker (display only; never auto-submits)
  useEffect(() => {
    if ((mode !== 'mcq' && mode !== 'coding') || !expiresAt) return;
    const intervalId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [expiresAt, mode]);

  const remainingMs = useMemo(
    () => getRemainingDeadlineMs(expiresAt, nowMs),
    [expiresAt, nowMs]
  );
  const isDeadlinePassed = remainingMs !== null && remainingMs <= 0;

  const answeredCount = useMemo(
    () => questions.filter((q) => answers[q.question_id] !== undefined).length,
    [answers, questions]
  );
  const activeQuestion = questions[currentIndex] ?? null;

  const handleStartAssessment = async () => {
    if (parsedAppId === null) return;
    await startLockRef.current.run(async () => {
      setBusyAction('start');
      setActionError(null);
      try {
        const started = await startExamSession(parsedAppId);
        setExamId(started.exam_id);
        setHasCodingPhase(started.has_coding_phase);
        setExpiresAt(started.expires_at);
        setNowMs(Date.now());
        setQuestions(started.questions);
        setCurrentIndex(0);
        setMode('mcq');
      } catch (err) {
        const parsed = extractAssessmentError(err);
        if (parsed.kind === 'duplicate') {
          await loadSession();
        } else if (parsed.kind === 'disabled') {
          setMode('disabled');
          setFatalError(parsed);
        } else if (parsed.kind === 'unavailable') {
          setMode('unavailable');
          setFatalError(parsed);
        } else if (parsed.kind === 'expired') {
          setMode('expired');
          setFatalError(parsed);
        } else {
          setActionError(parsed);
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleSubmitMcq = async () => {
    if (examId === null || isDeadlinePassed) return;
    await mcqSubmitLockRef.current.run(async () => {
      setBusyAction('mcq_submit');
      setActionError(null);
      setNotice(null);
      try {
        const payload = buildMcqSubmitAnswers(questions, answers);
        const result = await submitExamMcq(examId, payload);
        setMcqResult(result);
        setConfirmingMcqSubmit(false);
        if (result.assessment_phase === 'coding') {
          setNotice(
            `MCQ phase recorded (${result.score}/${result.total_questions}). Complete the coding phase below to finish your assessment.`
          );
          await loadCodingQuestion(examId);
        } else {
          setMode('completed');
        }
      } catch (err) {
        const parsed = extractAssessmentError(err);
        setConfirmingMcqSubmit(false);
        if (parsed.kind === 'expired') {
          setMode('expired');
          setFatalError(parsed);
        } else if (parsed.kind === 'duplicate') {
          setActionError(parsed);
        } else {
          setActionError({
            ...parsed,
            message: `${parsed.message} Your selected answers have been preserved.`,
          });
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleRunCode = async () => {
    if (examId === null || !codingQuestion || !selectedLanguage || !code.trim() || isDeadlinePassed) {
      return;
    }
    await runLockRef.current.run(async () => {
      setBusyAction('run');
      setActionError(null);
      try {
        const result = await runExamCode({
          exam_id: examId,
          code,
          language: selectedLanguage,
          custom_input: customInput,
        });
        setRunResult(result);
      } catch (err) {
        const parsed = extractAssessmentError(err);
        if (parsed.kind === 'expired') {
          setMode('expired');
          setFatalError(parsed);
        } else {
          setActionError({
            ...parsed,
            message: `${parsed.message} Your code has been preserved.`,
          });
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleSubmitCode = async () => {
    if (examId === null || !codingQuestion || !selectedLanguage || !code.trim() || isDeadlinePassed) {
      return;
    }
    await codeSubmitLockRef.current.run(async () => {
      setBusyAction('code_submit');
      setActionError(null);
      try {
        const result = await submitExamCode({
          exam_id: examId,
          question_id: codingQuestion.id,
          code,
          language: selectedLanguage,
        });
        setCodeResult(result);
        setConfirmingCodeSubmit(false);
        setMode('completed');
      } catch (err) {
        const parsed = extractAssessmentError(err);
        setConfirmingCodeSubmit(false);
        if (parsed.kind === 'expired') {
          setMode('expired');
          setFatalError(parsed);
        } else {
          setActionError({
            ...parsed,
            message: `${parsed.message} Your code has been preserved.`,
          });
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const renderDeadlineBanner = () => {
    if (!expiresAt || remainingMs === null) return null;
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
          isDeadlinePassed
            ? 'border-danger/40 bg-danger/10 text-danger'
            : 'border-border bg-surface/95 text-text-main'
        }`}
      >
        <div className="flex items-center gap-2 font-medium">
          <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            {isDeadlinePassed
              ? 'Server deadline reached'
              : `Time remaining: ${formatRemainingDuration(remainingMs)}`}
          </span>
        </div>
        <span className="text-xs text-text-muted">
          Deadline: {formatUtcDateTime(expiresAt)} (server-authoritative)
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <Link
          to="/applicant/applications"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-muted hover:text-text-main transition-colors"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Back to applications</span>
        </Link>
      </div>

      {mode === 'loading' && (
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <div
            className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin"
            aria-label="Loading assessment"
          />
          <p className="text-sm text-text-muted">Checking assessment session...</p>
        </div>
      )}

      {(mode === 'disabled' || mode === 'unavailable' || mode === 'error') && fatalError && (
        <section
          role="alert"
          className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-text-main">
                {mode === 'disabled'
                  ? 'Assessment currently disabled'
                  : mode === 'unavailable'
                  ? 'Assessment temporarily unavailable'
                  : 'Unable to load assessment'}
              </h1>
              <p className="text-sm text-text-muted leading-relaxed">{fatalError.message}</p>
              <p className="text-xs text-text-muted">
                No automatic grading or penalty occurred. If you experienced a technical interruption
                or need an accommodation, contact platform support.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {mode !== 'disabled' &&
              fatalError.kind !== 'forbidden' &&
              fatalError.kind !== 'blocked' &&
              fatalError.kind !== 'validation' && (
                <button
                  type="button"
                  onClick={() => void loadSession()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            <Link
              to="/applicant/applications"
              className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
            >
              Return to applications
            </Link>
          </div>
        </section>
      )}

      {mode === 'expired' && (
        <section
          role="alert"
          className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-4"
        >
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-text-main">Assessment deadline elapsed</h1>
              <p className="text-sm text-text-muted leading-relaxed">
                {fatalError?.message ||
                  'The server-authoritative deadline for this assessment has passed. Unsubmitted work was not graded automatically.'}
              </p>
              <p className="text-xs text-text-muted">
                If you encountered a technical interruption or require extra time as an
                accommodation, contact platform support for a deadline extension.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              to="/applicant/applications"
              className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
            >
              Return to applications
            </Link>
          </div>
        </section>
      )}

      {mode === 'instructions' && (
        <section className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2 pb-5 border-b border-border">
            <h1 className="text-2xl font-bold tracking-tight text-text-main">
              Integrated assessment
            </h1>
            <p className="text-sm text-text-muted leading-relaxed">
              Review these instructions before starting. Starting creates a timed session with a
              server-authoritative deadline.
            </p>
          </div>

          <ul className="space-y-2.5 text-sm text-text-main list-disc pl-5">
            <li>
              Complete the multiple-choice section first. If a coding question is assigned to your
              assessment, you will proceed to it immediately after submitting your MCQ answers.
            </li>
            <li>
              No camera, microphone, or behavioral monitoring is used. A human recruiter reviews
              completed assessment results.
            </li>
            <li>
              If a request fails temporarily, your selected answers and code remain in this page so
              you can try again without losing work.
            </li>
            <li>
              If you require accessibility accommodations or experience a technical interruption
              affecting your deadline, contact platform support to request an extension.
            </li>
          </ul>

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {actionError.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void handleStartAssessment()}
              disabled={busyAction === 'start'}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
            >
              <span>{busyAction === 'start' ? 'Starting assessment...' : 'Start assessment'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <Link
              to="/applicant/applications"
              className="px-4 py-2.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
            >
              Cancel
            </Link>
          </div>
        </section>
      )}

      {mode === 'mcq' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-border">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-text-main">
                Multiple-choice assessment
              </h1>
              <p className="text-sm text-text-muted">
                {answeredCount} of {questions.length} answered
                {hasCodingPhase ? ' · Coding phase follows after submission' : ''}
              </p>
            </div>
          </div>

          {renderDeadlineBanner()}

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {actionError.message}
            </div>
          )}

          {isDeadlinePassed && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger space-y-1"
            >
              <p className="font-semibold">Deadline elapsed</p>
              <p>
                New submissions are disabled because the server deadline passed. Contact platform
                support for technical interruptions or accommodation extensions.
              </p>
            </div>
          )}

          {questions.length > 0 && (
            <div className="flex flex-wrap gap-2" role="navigation" aria-label="Question navigator">
              {questions.map((q, idx) => {
                const isActive = idx === currentIndex;
                const isAnswered = answers[q.question_id] !== undefined;
                return (
                  <button
                    key={q.question_id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    aria-current={isActive ? 'step' : undefined}
                    aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ', unanswered'}`}
                    className={`w-10 h-10 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'border-primary bg-primary text-primary-fg'
                        : isAnswered
                        ? 'border-primary/50 bg-primary/10 text-text-main hover:bg-primary/20'
                        : 'border-border bg-surface text-text-muted hover:bg-surface-hover'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          )}

          {activeQuestion ? (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                <span>
                  Question {currentIndex + 1} of {questions.length}
                </span>
                <span>
                  {activeQuestion.skill_tag || 'General'}
                  {activeQuestion.difficulty_level ? ` · ${activeQuestion.difficulty_level}` : ''}
                </span>
              </div>

              <fieldset className="space-y-4">
                <legend className="text-base sm:text-lg font-semibold text-text-main leading-relaxed mb-2">
                  {activeQuestion.question_text}
                </legend>
                <div className="space-y-2.5">
                  {VALID_MCQ_ANSWERS.map((choice) => {
                    const optionText = activeQuestion[OPTION_FIELD_MAP[choice]];
                    if (optionText === null) return null;
                    const checked = answers[activeQuestion.question_id] === choice;
                    const inputId = `q-${activeQuestion.question_id}-${choice}`;
                    return (
                      <label
                        key={choice}
                        htmlFor={inputId}
                        className={`flex items-start gap-3 p-3.5 rounded-lg border transition-colors cursor-pointer ${
                          checked
                            ? 'border-primary bg-primary/10 text-text-main'
                            : 'border-border bg-surface hover:bg-surface-hover text-text-main'
                        }`}
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name={`question-${activeQuestion.question_id}`}
                          value={choice}
                          checked={checked}
                          onChange={() =>
                            setAnswers((prev) => ({
                              ...prev,
                              [activeQuestion.question_id]: choice,
                            }))
                          }
                          className="mt-1 accent-primary"
                        />
                        <span className="text-sm leading-relaxed">
                          <span className="font-semibold mr-2">{choice}.</span>
                          {optionText}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    disabled={currentIndex === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCurrentIndex((i) => Math.min(questions.length - 1, i + 1))
                    }
                    disabled={currentIndex >= questions.length - 1}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {!confirmingMcqSubmit ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingMcqSubmit(true)}
                    disabled={isDeadlinePassed || busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Submit MCQ answers</span>
                  </button>
                ) : null}
              </div>

              {confirmingMcqSubmit && (
                <div
                  role="region"
                  aria-label="Confirm MCQ submission"
                  className="rounded-lg border border-border bg-surface-subtle/70 p-4 space-y-3"
                >
                  <p className="text-sm text-text-main">
                    Submit <strong>{answeredCount}</strong> of{' '}
                    <strong>{questions.length}</strong> answered question(s)?
                    {answeredCount < questions.length
                      ? ` ${questions.length - answeredCount} unanswered question(s) will be scored as unanswered.`
                      : ''}
                    {hasCodingPhase
                      ? ' You will proceed to the coding phase immediately after.'
                      : ' You cannot change MCQ answers after submitting.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleSubmitMcq()}
                      disabled={busyAction === 'mcq_submit' || isDeadlinePassed}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <span>
                        {busyAction === 'mcq_submit' ? 'Submitting...' : 'Confirm submission'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingMcqSubmit(false)}
                      disabled={busyAction === 'mcq_submit'}
                      className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
                    >
                      Keep reviewing
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}

      {mode === 'coding' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-border">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Coding phase</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-text-main">
                {codingQuestion ? codingQuestion.title : 'Coding assessment'}
              </h1>
            </div>
          </div>

          {renderDeadlineBanner()}

          {notice && (
            <div
              role="status"
              className="rounded-lg border border-border bg-surface-subtle/70 px-4 py-3 text-sm text-text-main"
            >
              {notice}
            </div>
          )}

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {actionError.message}
            </div>
          )}

          {codingLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3">
              <div
                className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin"
                aria-label="Loading coding question"
              />
              <p className="text-sm text-text-muted">Loading assigned coding question...</p>
            </div>
          ) : codingLoadError ? (
            <section
              role="alert"
              className="bg-surface/95 border border-border rounded-xl p-6 space-y-4"
            >
              <h2 className="text-lg font-semibold text-text-main">
                Unable to load coding question
              </h2>
              <p className="text-sm text-text-muted">{codingLoadError.message}</p>
              {examId !== null && (
                <button
                  type="button"
                  onClick={() => void loadCodingQuestion(examId)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </section>
          ) : codingQuestion ? (
            <div className="space-y-5">
              <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
                  <span>Difficulty: {codingQuestion.difficulty}</span>
                  {codingQuestion.time_limit !== null && (
                    <span>Time limit: {codingQuestion.time_limit}s</span>
                  )}
                  <span>
                    Question {codingQuestion.question_number} of {codingQuestion.total_questions}
                  </span>
                </div>

                <div className="space-y-2">
                  <h2 className="text-sm font-semibold text-text-main">Problem description</h2>
                  <p className="text-sm text-text-main whitespace-pre-wrap leading-relaxed">
                    {codingQuestion.description}
                  </p>
                </div>

                {codingQuestion.input_format && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                      Input format
                    </h3>
                    <p className="text-sm text-text-main whitespace-pre-wrap">
                      {codingQuestion.input_format}
                    </p>
                  </div>
                )}

                {codingQuestion.output_format && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                      Output format
                    </h3>
                    <p className="text-sm text-text-main whitespace-pre-wrap">
                      {codingQuestion.output_format}
                    </p>
                  </div>
                )}

                {codingQuestion.constraints && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                      Constraints
                    </h3>
                    <p className="text-sm text-text-main whitespace-pre-wrap">
                      {codingQuestion.constraints}
                    </p>
                  </div>
                )}

                {(codingQuestion.sample_input !== null ||
                  codingQuestion.sample_output !== null) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    {codingQuestion.sample_input !== null && (
                      <div className="space-y-1">
                        <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                          Sample input
                        </h3>
                        <pre className="rounded-lg border border-border bg-bg p-3 text-xs font-mono text-text-main whitespace-pre-wrap overflow-x-auto">
                          {codingQuestion.sample_input}
                        </pre>
                      </div>
                    )}
                    {codingQuestion.sample_output !== null && (
                      <div className="space-y-1">
                        <h3 className="text-xs font-semibold text-text-muted uppercase tracking-wide">
                          Sample output
                        </h3>
                        <pre className="rounded-lg border border-border bg-bg p-3 text-xs font-mono text-text-main whitespace-pre-wrap overflow-x-auto">
                          {codingQuestion.sample_output}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </section>

              <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="coding-language-select"
                      className="block text-sm font-semibold text-text-main"
                    >
                      Language
                    </label>
                    <select
                      id="coding-language-select"
                      value={selectedLanguage}
                      onChange={(e) => setSelectedLanguage(e.target.value)}
                      className="h-10 px-3 rounded-lg border border-border bg-surface text-sm text-text-main focus:border-primary"
                    >
                      {codingQuestion.allowed_languages.map((lang) => (
                        <option key={lang} value={lang}>
                          {LANGUAGE_LABELS[lang.toLowerCase()] ?? lang}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-xs text-text-muted">
                    Use Tab normally to move between page controls. Hidden evaluation tests are
                    never displayed.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="coding-editor-textarea"
                    className="block text-sm font-semibold text-text-main"
                  >
                    Solution code
                  </label>
                  <textarea
                    id="coding-editor-textarea"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    rows={14}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                    placeholder="Write your solution here..."
                    className="w-full rounded-lg border border-border bg-bg p-3.5 text-sm font-mono text-text-main placeholder:text-text-muted/60 focus:border-primary resize-y"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="coding-custom-input"
                    className="block text-sm font-medium text-text-main"
                  >
                    Custom input (optional, for Run code only)
                  </label>
                  <textarea
                    id="coding-custom-input"
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    rows={3}
                    spellCheck={false}
                    placeholder="Provide stdin to test with Run code..."
                    className="w-full rounded-lg border border-border bg-bg p-3 text-xs font-mono text-text-main placeholder:text-text-muted/60 focus:border-primary resize-y"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleRunCode()}
                    disabled={
                      busyAction !== null ||
                      !code.trim() ||
                      !selectedLanguage ||
                      isDeadlinePassed
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" aria-hidden="true" />
                    <span>{busyAction === 'run' ? 'Running...' : 'Run code'}</span>
                  </button>

                  {!confirmingCodeSubmit && (
                    <button
                      type="button"
                      onClick={() => setConfirmingCodeSubmit(true)}
                      disabled={
                        busyAction !== null ||
                        !code.trim() ||
                        !selectedLanguage ||
                        isDeadlinePassed
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      <span>Submit solution</span>
                    </button>
                  )}
                </div>

                {confirmingCodeSubmit && (
                  <div
                    role="region"
                    aria-label="Confirm code submission"
                    className="rounded-lg border border-border bg-surface-subtle/70 p-4 space-y-3"
                  >
                    <p className="text-sm text-text-main">
                      Submit your <strong>{LANGUAGE_LABELS[selectedLanguage] ?? selectedLanguage}</strong>{' '}
                      solution for final evaluation? This closes the coding phase once graded.
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleSubmitCode()}
                        disabled={busyAction === 'code_submit' || isDeadlinePassed}
                        className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {busyAction === 'code_submit' ? 'Evaluating...' : 'Confirm submission'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingCodeSubmit(false)}
                        disabled={busyAction === 'code_submit'}
                        className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {runResult && (
                  <div
                    role="status"
                    className="rounded-lg border border-border bg-bg p-4 space-y-3 text-xs font-mono"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-sans text-xs text-text-muted">
                      <span>
                        Run status:{' '}
                        <strong className="text-text-main">
                          {runResult.status_description || runResult.status}
                        </strong>
                      </span>
                      {runResult.execution_time !== null && (
                        <span>Time: {runResult.execution_time}s</span>
                      )}
                    </div>
                    {runResult.stdout !== null && runResult.stdout !== '' && (
                      <div>
                        <div className="font-sans font-semibold text-text-muted mb-1">Output</div>
                        <pre className="whitespace-pre-wrap text-text-main">{runResult.stdout}</pre>
                      </div>
                    )}
                    {runResult.stderr !== null && runResult.stderr !== '' && (
                      <div>
                        <div className="font-sans font-semibold text-danger mb-1">Error output</div>
                        <pre className="whitespace-pre-wrap text-danger">{runResult.stderr}</pre>
                      </div>
                    )}
                    {runResult.compile_output !== null && runResult.compile_output !== '' && (
                      <div>
                        <div className="font-sans font-semibold text-danger mb-1">
                          Compilation output
                        </div>
                        <pre className="whitespace-pre-wrap text-danger">
                          {runResult.compile_output}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          ) : null}
        </div>
      )}

      {mode === 'completed' && (
        <section className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-6 h-6 text-primary shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-text-main">
                Assessment submitted
              </h1>
              <p className="text-sm text-text-muted leading-relaxed">
                Your assessment responses have been recorded and are awaiting human recruiter
                review. No automatic hiring or rejection decision is made here.
              </p>
            </div>
          </div>

          {mcqResult && (
            <div className="rounded-lg border border-border bg-bg p-4 space-y-1 text-sm">
              <div className="font-semibold text-text-main">Multiple-choice summary</div>
              <p className="text-text-muted">
                Recorded score: {mcqResult.score} / {mcqResult.total_questions} (
                {mcqResult.percentage}%)
              </p>
            </div>
          )}

          {codeResult && (
            <div className="rounded-lg border border-border bg-bg p-4 space-y-3 text-sm">
              <div className="font-semibold text-text-main">Coding evaluation summary</div>
              <p className="text-text-muted">
                Status: <strong className="text-text-main">{codeResult.status}</strong>
                {codeResult.passed_tests !== null && codeResult.total_tests !== null
                  ? ` · ${codeResult.passed_tests} / ${codeResult.total_tests} tests passed`
                  : ''}
                {codeResult.score !== null ? ` · Score: ${codeResult.score}%` : ''}
              </p>
              {codeResult.message && <p className="text-text-muted">{codeResult.message}</p>}
              {codeResult.test_results.length > 0 && (
                <ul className="space-y-1 text-xs text-text-muted">
                  {codeResult.test_results.map((t, idx) => (
                    <li key={`${t.id ?? idx}`}>
                      Test {t.id ?? idx + 1}:{' '}
                      <strong className="text-text-main">{t.passed ? 'Passed' : 'Not passed'}</strong>
                      {t.status ? ` (${t.status})` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="pt-1">
            <Link
              to="/applicant/applications"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors"
            >
              <span>Return to applications</span>
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

export default LiveIntegratedAssessment;

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  MessageSquareText,
  RefreshCw,
  Send,
} from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import {
  extractAssessmentError,
  fetchAiInterviewSummary,
  fetchMyAiInterviews,
  finishAiInterview,
  startOrResumeAiInterview,
  submitAiInterviewAnswer,
} from '../../services/assessmentService';
import {
  createSubmissionLock,
  DEFAULT_AI_DISCLOSURE,
  deriveCoverageFromAnswers,
  MAX_AI_ANSWER_LENGTH,
  parsePositiveRouteId,
  type AiInterviewAnswerDetail,
  type AiInterviewDisclosure,
  type AiInterviewEvaluation,
  type AiInterviewFullSummaryData,
  type AiInterviewSessionListItem,
  type AiInterviewSummaryCore,
  type AssessmentApiError,
} from '../../types/assessment';

type ViewMode =
  | 'loading'
  | 'disclosure'
  | 'active'
  | 'completed'
  | 'disabled'
  | 'error';

interface ActiveQuestionState {
  questionNumber: number;
  maxQuestions: number;
  text: string;
  questionType: string;
  difficulty: string;
  suggestedSeconds: number;
}

export function LiveAiInterview() {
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

  const [existingSession, setExistingSession] = useState<AiInterviewSessionListItem | null>(null);
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [jobTitle, setJobTitle] = useState<string | null>(null);
  const [disclosure, setDisclosure] = useState<AiInterviewDisclosure>(DEFAULT_AI_DISCLOSURE);

  const [activeQuestion, setActiveQuestion] = useState<ActiveQuestionState | null>(null);
  const [responseText, setResponseText] = useState('');
  const [lastEvaluation, setLastEvaluation] = useState<AiInterviewEvaluation | null>(null);
  const [lastQuestionNumber, setLastQuestionNumber] = useState<number | null>(null);
  const [confirmingFinish, setConfirmingFinish] = useState(false);

  const [summaryCore, setSummaryCore] = useState<AiInterviewSummaryCore | null>(null);
  const [fullSummary, setFullSummary] = useState<AiInterviewFullSummaryData | null>(null);

  const [busyAction, setBusyAction] = useState<'start' | 'submit' | 'finish' | null>(null);
  const startLockRef = useRef(createSubmissionLock());
  const submitLockRef = useRef(createSubmissionLock());
  const finishLockRef = useRef(createSubmissionLock());
  const questionStartedAtRef = useRef<number>(0);
  const requestIdRef = useRef(0);

  const loadInitialState = useCallback(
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

      try {
        const sessions = await fetchMyAiInterviews(signal);
        if (signal?.aborted || requestIdRef.current !== reqId) return;

        const matching = sessions.filter((s) => s.application_id === parsedAppId);
        const latest = matching[0] ?? null;
        setExistingSession(latest);

        if (latest && (latest.status === 'completed' || latest.status === 'terminated')) {
          setSessionId(latest.session_id);
          setJobTitle(latest.job_title);
          try {
            const sum = await fetchAiInterviewSummary(latest.session_id, signal);
            if (signal?.aborted || requestIdRef.current !== reqId) return;
            setFullSummary(sum);
            setSummaryCore(sum.summary);
            if (sum.ai_disclosure) setDisclosure(sum.ai_disclosure);
            setMode('completed');
            return;
          } catch (sumErr) {
            if (signal?.aborted || requestIdRef.current !== reqId) return;
            const parsed = extractAssessmentError(sumErr);
            if (parsed.kind === 'disabled') {
              setMode('disabled');
              setFatalError(parsed);
            } else {
              setMode('error');
              setFatalError(parsed);
            }
            return;
          }
        }

        setMode('disclosure');
      } catch (err) {
        if (signal?.aborted || requestIdRef.current !== reqId) return;
        const parsed = extractAssessmentError(err);
        if (parsed.kind === 'disabled') {
          setMode('disabled');
          setFatalError(parsed);
        } else {
          setMode('error');
          setFatalError(parsed);
        }
      }
    },
    [parsedAppId]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      setExistingSession(null);
      setSessionId(null);
      setActiveQuestion(null);
      setResponseText('');
      setLastEvaluation(null);
      setLastQuestionNumber(null);
      setSummaryCore(null);
      setFullSummary(null);
      void loadInitialState(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [loadInitialState, user?.user_id]);

  const loadCompletedSummary = useCallback(async (targetSessionId: number) => {
    try {
      const sum = await fetchAiInterviewSummary(targetSessionId);
      setFullSummary(sum);
      setSummaryCore(sum.summary);
      if (sum.ai_disclosure) setDisclosure(sum.ai_disclosure);
    } catch {
      // Keep already-returned completion summaryCore intact if detail refresh fails.
    }
  }, []);

  const handleStartOrResume = async () => {
    if (parsedAppId === null) return;
    await startLockRef.current.run(async () => {
      setBusyAction('start');
      setActionError(null);
      try {
        const started = await startOrResumeAiInterview(parsedAppId);
        setSessionId(started.session_id);
        setJobTitle(started.job_title);
        if (started.ai_disclosure) setDisclosure(started.ai_disclosure);
        setActiveQuestion({
          questionNumber: started.question_number,
          maxQuestions: started.max_questions,
          text: started.first_question,
          questionType: started.question_type,
          difficulty: started.question_difficulty,
          suggestedSeconds: started.time_allowed_s,
        });
        questionStartedAtRef.current = Date.now();
        setMode('active');
      } catch (err) {
        const parsed = extractAssessmentError(err);
        if (parsed.kind === 'disabled') {
          setMode('disabled');
          setFatalError(parsed);
        } else {
          setActionError(parsed);
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleSubmitAnswer = async () => {
    if (sessionId === null || !activeQuestion) return;
    const trimmed = responseText.trim();
    if (!trimmed) {
      setActionError({
        kind: 'validation',
        status: 400,
        message: 'Enter a text response before submitting.',
      });
      return;
    }
    if (trimmed.length > MAX_AI_ANSWER_LENGTH) {
      setActionError({
        kind: 'validation',
        status: 400,
        message: `Response must be ${MAX_AI_ANSWER_LENGTH.toLocaleString()} characters or fewer.`,
      });
      return;
    }

    await submitLockRef.current.run(async () => {
      setBusyAction('submit');
      setActionError(null);
      const elapsedSeconds =
        questionStartedAtRef.current > 0
          ? Math.max(0, Math.floor((Date.now() - questionStartedAtRef.current) / 1000))
          : 0;
      try {
        const result = await submitAiInterviewAnswer(sessionId, {
          response_text: trimmed,
          question_number: activeQuestion.questionNumber,
          question_text: activeQuestion.text,
          time_used_s: elapsedSeconds,
        });
        if (result.ai_disclosure) setDisclosure(result.ai_disclosure);
        setLastEvaluation(result.evaluation);
        setLastQuestionNumber(result.question_number);
        setResponseText('');

        if (result.interview_complete) {
          setSummaryCore(result.summary);
          setActiveQuestion(null);
          setMode('completed');
          await loadCompletedSummary(sessionId);
        } else if (result.next_question) {
          setActiveQuestion({
            questionNumber: result.next_question_number ?? result.question_number + 1,
            maxQuestions: activeQuestion.maxQuestions,
            text: result.next_question,
            questionType: result.next_question_type ?? 'technical',
            difficulty: result.next_question_difficulty ?? 'medium',
            suggestedSeconds: result.next_question_time ?? 90,
          });
          questionStartedAtRef.current = Date.now();
        }
      } catch (err) {
        const parsed = extractAssessmentError(err);
        if (parsed.kind === 'disabled') {
          setMode('disabled');
          setFatalError(parsed);
        } else {
          setActionError({
            ...parsed,
            message: `${parsed.message} Your unsent response has been preserved.`,
          });
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const handleFinishEarly = async () => {
    if (sessionId === null) return;
    await finishLockRef.current.run(async () => {
      setBusyAction('finish');
      setActionError(null);
      try {
        const finished = await finishAiInterview(sessionId);
        setSummaryCore(finished.summary);
        if (finished.ai_disclosure) setDisclosure(finished.ai_disclosure);
        setConfirmingFinish(false);
        setActiveQuestion(null);
        setMode('completed');
        await loadCompletedSummary(sessionId);
      } catch (err) {
        const parsed = extractAssessmentError(err);
        setConfirmingFinish(false);
        if (parsed.kind === 'disabled') {
          setMode('disabled');
          setFatalError(parsed);
        } else {
          setActionError({
            ...parsed,
            message: `${parsed.message} Your current session and unsent response have been preserved.`,
          });
        }
      } finally {
        setBusyAction(null);
      }
    });
  };

  const answersList: AiInterviewAnswerDetail[] = useMemo(
    () => fullSummary?.answers ?? [],
    [fullSummary]
  );

  const coverageInfo = useMemo(
    () => deriveCoverageFromAnswers(answersList, summaryCore),
    [answersList, summaryCore]
  );

  const displayOverallScore =
    fullSummary?.overall_score !== undefined
      ? fullSummary.overall_score
      : summaryCore?.overall_score ?? null;

  const renderDisclosureBox = (title = 'AI processing & privacy disclosure') => (
    <div className="rounded-xl border border-border bg-surface-subtle/70 p-5 space-y-3 text-sm">
      <h2 className="font-semibold text-text-main">{title}</h2>
      <ul className="space-y-2 text-text-muted leading-relaxed list-disc pl-5">
        <li>
          <strong className="text-text-main">Text-only interview:</strong> {disclosure.ai_processing}
        </li>
        <li>
          <strong className="text-text-main">No surveillance:</strong> No camera, microphone, audio
          recording, behavioral tracking, or punitive warning system is used.
        </li>
        <li>
          <strong className="text-text-main">AI limitations:</strong> {disclosure.ai_limitations}
        </li>
        <li>
          <strong className="text-text-main">Human review:</strong> {disclosure.human_review}
        </li>
        <li>
          <strong className="text-text-main">Support &amp; accommodations:</strong>{' '}
          {disclosure.support}
        </li>
      </ul>
    </div>
  );

  return (
    <div className="space-y-6 max-w-4xl">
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
            aria-label="Loading AI interview"
          />
          <p className="text-sm text-text-muted">Checking interview session...</p>
        </div>
      )}

      {(mode === 'disabled' || mode === 'error') && fatalError && (
        <section
          role="alert"
          className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-4"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5">
              <h1 className="text-xl font-bold text-text-main">
                {mode === 'disabled'
                  ? 'AI interview currently disabled'
                  : 'Unable to load AI interview'}
              </h1>
              <p className="text-sm text-text-muted leading-relaxed">{fatalError.message}</p>
              <p className="text-xs text-text-muted">{disclosure.support}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {mode !== 'disabled' && fatalError.kind !== 'validation' && (
              <button
                type="button"
                onClick={() => void loadInitialState()}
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

      {mode === 'disclosure' && (
        <section className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2 pb-4 border-b border-border">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-text-muted">
              <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Candidate-controlled text interview</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-text-main">
              {existingSession?.status === 'in_progress'
                ? 'Resume text interview'
                : 'Text-based AI interview'}
            </h1>
            <p className="text-sm text-text-muted">
              {existingSession?.status === 'in_progress'
                ? `You have an in-progress session (${existingSession.total_questions} of ${existingSession.max_questions} answered). Resume whenever you are ready.`
                : 'Read the disclosure below before choosing to begin. Nothing starts until you click the button.'}
            </p>
          </div>

          {renderDisclosureBox()}

          {actionError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {actionError.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleStartOrResume()}
              disabled={busyAction === 'start'}
              className="px-5 py-2.5 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busyAction === 'start'
                ? 'Preparing session...'
                : existingSession?.status === 'in_progress'
                ? 'Resume interview'
                : 'Start text interview'}
            </button>
            <Link
              to="/applicant/applications"
              className="px-4 py-2.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors"
            >
              Back to applications
            </Link>
          </div>
        </section>
      )}

      {mode === 'active' && activeQuestion && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-border">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-text-main">
                Text interview{jobTitle ? ` — ${jobTitle}` : ''}
              </h1>
              <p className="text-sm text-text-muted">
                Question {activeQuestion.questionNumber} of {activeQuestion.maxQuestions} · Text
                only · No camera or monitoring
              </p>
            </div>
            {!confirmingFinish && (
              <button
                type="button"
                onClick={() => setConfirmingFinish(true)}
                disabled={busyAction !== null}
                className="px-3.5 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-60 transition-colors w-fit cursor-pointer"
              >
                Finish interview early
              </button>
            )}
          </div>

          {confirmingFinish && (
            <div
              role="region"
              aria-label="Confirm finishing interview"
              className="rounded-lg border border-border bg-surface-subtle/70 p-4 space-y-3"
            >
              <p className="text-sm text-text-main">
                Finish this interview now? Any answers you have already submitted will be saved for
                human recruiter review.
                {responseText.trim()
                  ? ' Your currently unsent text draft will not be submitted.'
                  : ''}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleFinishEarly()}
                  disabled={busyAction === 'finish'}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busyAction === 'finish' ? 'Finishing...' : 'Confirm finish'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingFinish(false)}
                  disabled={busyAction === 'finish'}
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
                >
                  Continue interview
                </button>
              </div>
            </div>
          )}

          {lastEvaluation && lastQuestionNumber !== null && (
            <div
              role="status"
              className="rounded-lg border border-border bg-surface/95 px-4 py-3.5 space-y-1 text-sm"
            >
              <div className="font-semibold text-text-main">
                Response recorded for Question {lastQuestionNumber}
                {lastEvaluation.evaluation_available && lastEvaluation.score !== null
                  ? ` · AI feedback score: ${lastEvaluation.score} / 100`
                  : ' · AI evaluation unavailable (saved for human review)'}
              </div>
              {lastEvaluation.feedback && (
                <p className="text-text-muted text-xs leading-relaxed">{lastEvaluation.feedback}</p>
              )}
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

          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center gap-3 text-xs text-text-muted">
              <span>Type: {activeQuestion.questionType}</span>
              <span>Difficulty: {activeQuestion.difficulty}</span>
              <span>Suggested pace: ~{activeQuestion.suggestedSeconds}s (not enforced)</span>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="ai-interview-response"
                className="block text-base sm:text-lg font-semibold text-text-main leading-relaxed"
              >
                {activeQuestion.text}
              </label>
              <textarea
                id="ai-interview-response"
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                rows={7}
                maxLength={MAX_AI_ANSWER_LENGTH + 50}
                placeholder="Type your response here..."
                className="w-full rounded-lg border border-border bg-bg p-3.5 text-sm text-text-main placeholder:text-text-muted/60 focus:border-primary resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                <span>
                  Your draft stays in this page if a submission request fails temporarily.
                </span>
                <span>
                  {responseText.length.toLocaleString()} / {MAX_AI_ANSWER_LENGTH.toLocaleString()}{' '}
                  characters
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void handleSubmitAnswer()}
                disabled={busyAction !== null || !responseText.trim()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>{busyAction === 'submit' ? 'Submitting...' : 'Submit answer'}</span>
              </button>
            </div>
          </section>

          <details className="rounded-lg border border-border bg-surface/95 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium text-text-main">
              AI disclosure, human review &amp; support
            </summary>
            <div className="mt-3 space-y-2 text-xs text-text-muted leading-relaxed">
              <p>{disclosure.ai_processing}</p>
              <p>{disclosure.ai_limitations}</p>
              <p>{disclosure.human_review}</p>
              <p>{disclosure.support}</p>
            </div>
          </details>
        </div>
      )}

      {mode === 'completed' && (
        <div className="space-y-6">
          <section className="bg-surface/95 border border-border rounded-xl p-6 sm:p-8 space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-primary shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1.5">
                <h1 className="text-2xl font-bold tracking-tight text-text-main">
                  Interview completed
                </h1>
                <p className="text-sm text-text-muted leading-relaxed">
                  {summaryCore?.summary ||
                    'Your text-based interview responses have been recorded and are awaiting human recruiter review.'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-lg border border-border bg-bg p-4 space-y-1">
                <div className="text-xs font-medium text-text-muted">AI evaluation coverage</div>
                <div className="text-sm font-semibold text-text-main">
                  {coverageInfo.coverage === 'complete'
                    ? 'Complete evaluation'
                    : coverageInfo.coverage === 'partial'
                    ? 'Partial evaluation'
                    : 'AI evaluation unavailable'}
                </div>
                <div className="text-xs text-text-muted">
                  {coverageInfo.evaluatedAnswers} of {coverageInfo.totalAnswers} recorded answer(s)
                  evaluated by AI
                </div>
              </div>

              <div className="rounded-lg border border-border bg-bg p-4 space-y-1">
                <div className="text-xs font-medium text-text-muted">Average AI feedback score</div>
                <div className="text-sm font-semibold text-text-main">
                  {displayOverallScore !== null
                    ? `${displayOverallScore} / 100`
                    : 'Not evaluated'}
                </div>
                <div className="text-xs text-text-muted">
                  {coverageInfo.coverage === 'partial'
                    ? 'Reflects evaluated answers only — not a hiring recommendation.'
                    : coverageInfo.coverage === 'unavailable'
                    ? 'AI service errors never count against you.'
                    : 'Informational feedback only — not a hiring recommendation.'}
                </div>
              </div>
            </div>
          </section>

          {answersList.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-semibold text-text-main">Recorded responses</h2>
              <div className="space-y-3">
                {answersList.map((ans) => (
                  <article
                    key={ans.question_number}
                    className="bg-surface/95 border border-border rounded-xl p-5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                      <span>Question {ans.question_number}</span>
                      <span>
                        {ans.score !== null ? `AI score: ${ans.score} / 100` : 'Not evaluated'}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-text-main">{ans.question}</h3>
                    <p className="text-sm text-text-main whitespace-pre-wrap leading-relaxed bg-bg border border-border rounded-lg p-3">
                      {ans.transcript}
                    </p>
                    {ans.feedback && (
                      <p className="text-xs text-text-muted leading-relaxed">
                        <strong className="text-text-main">Feedback:</strong> {ans.feedback}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {renderDisclosureBox('Human review & support')}

          <div>
            <Link
              to="/applicant/applications"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover transition-colors"
            >
              <span>Return to applications</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default LiveAiInterview;

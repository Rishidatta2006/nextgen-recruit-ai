import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  Info,
  ClipboardList,
  Clock,
  FileText,
  X,
} from 'lucide-react';
import { useRecruiterData } from '../../context/recruiterDataContextValue';
import { PreviewNotice, StatusLabel } from '../../components/applicant/StatusBadge';

type PendingDecision = 'Hired' | 'Rejected' | null;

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

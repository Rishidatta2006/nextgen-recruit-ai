import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, CheckCircle2, AlertCircle, X } from 'lucide-react';
import {
  PIPELINE_STAGES,
  type PipelineCandidate,
  type PipelineStage,
  useRecruiterData,
} from '../../context/RecruiterDataContext';
import { PreviewNotice } from '../../components/applicant/StatusBadge';

const CONSEQUENTIAL_STAGES: PipelineStage[] = ['Offer', 'Hired', 'Rejected'];

export default function Applicants() {
  const { candidates, moveCandidateStage } = useRecruiterData();
  const [searchParams, setSearchParams] = useSearchParams();
  const feedbackTimerRef = useRef<number | null>(null);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [activeColumn, setActiveColumn] = useState<PipelineStage | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState(() => searchParams.get('role') ?? 'All');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [pendingMove, setPendingMove] = useState<{
    candidate: PipelineCandidate;
    nextStage: PipelineStage;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingMove) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingMove(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingMove]);

  const showFeedback = (result: { ok: boolean; message: string }) => {
    setFeedback(result);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 3500);
  };

  const roles = useMemo(
    () => ['All', ...Array.from(new Set(candidates.map((c) => c.role)))],
    [candidates]
  );

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((c) => {
      const matchesSearch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q);
      const matchesRole = roleFilter === 'All' || c.role === roleFilter;
      return matchesSearch && matchesRole;
    });
  }, [candidates, searchQuery, roleFilter]);

  const hasFilters = searchQuery.trim() !== '' || roleFilter !== 'All';

  const clearFilters = () => {
    setSearchQuery('');
    setRoleFilter('All');
    if (searchParams.has('role')) {
      const next = new URLSearchParams(searchParams);
      next.delete('role');
      setSearchParams(next, { replace: true });
    }
  };

  const requestStageMove = (id: string, nextStage: PipelineStage) => {
    const candidate = candidates.find((c) => c.id === id);
    if (!candidate || candidate.status === nextStage) return;

    if (CONSEQUENTIAL_STAGES.includes(nextStage)) {
      setPendingMove({ candidate, nextStage });
      return;
    }

    showFeedback(moveCandidateStage(id, nextStage));
  };

  const confirmPendingMove = () => {
    if (!pendingMove) return;
    const timestamp = new Date().toLocaleString();
    showFeedback(
      moveCandidateStage(
        pendingMove.candidate.id,
        pendingMove.nextStage,
        `Moved to ${pendingMove.nextStage} by recruiter on ${timestamp} (preview session).`
      )
    );
    setPendingMove(null);
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedId(id);
  };

  const handleDrop = (e: React.DragEvent, stage: PipelineStage) => {
    e.preventDefault();
    setActiveColumn(null);
    const id = e.dataTransfer.getData('text/plain');
    setDraggedId(null);
    if (id) {
      requestStageMove(id, stage);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
            Hiring pipeline
          </h1>
          <p className="text-sm text-text-muted">
            Drag candidates between stages or use the stage selector on each card. Match percentages
            are advisory sample values and never replace recruiter review.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative">
            <label htmlFor="pipeline-search" className="sr-only">
              Search candidates
            </label>
            <Search
              className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="pipeline-search"
              type="search"
              placeholder="Search name, role, or location"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-64 h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main placeholder:text-text-muted/70 focus:border-primary"
            />
          </div>
          <div>
            <label htmlFor="pipeline-role" className="sr-only">
              Filter by role
            </label>
            <select
              id="pipeline-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="w-full sm:w-52 h-10 px-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
            >
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r === 'All' ? 'All roles' : r}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <PreviewNotice message="Demo preview mode — stage changes persist for this session only until connected to the FastAPI pipeline API." />

      {feedback && (
        <div
          role={feedback.ok ? 'status' : 'alert'}
          aria-live="polite"
          className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm ${
            feedback.ok
              ? 'border-success/25 bg-success/10 text-success'
              : 'border-danger/25 bg-danger/10 text-danger'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {hasFilters && (
        <div className="flex items-center justify-between gap-3 text-xs text-text-muted">
          <span>
            Showing {filteredCandidates.length} of {candidates.length} candidate
            {candidates.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={clearFilters}
            className="font-medium text-primary hover:underline cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      )}

      {filteredCandidates.length === 0 ? (
        <div className="bg-surface/95 border border-border rounded-xl p-12 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No matching candidates</h2>
          <p className="text-sm text-text-muted">
            Adjust your search or clear the active role filter to see all pipeline records.
          </p>
          <button
            type="button"
            onClick={clearFilters}
            className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {PIPELINE_STAGES.map((stage) => {
            const stageCandidates = filteredCandidates.filter((c) => c.status === stage);
            const isOver = activeColumn === stage;

            return (
              <section
                key={stage}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (!isOver) setActiveColumn(stage);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setActiveColumn(null);
                  }
                }}
                onDrop={(e) => handleDrop(e, stage)}
                aria-label={`${stage} stage`}
                className={`bg-surface/95 border rounded-xl transition-colors ${
                  isOver ? 'border-primary bg-primary/[0.04]' : 'border-border'
                }`}
              >
                <div className="px-5 py-3 border-b border-border flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-text-main">{stage}</h2>
                  <span className="text-xs font-mono text-text-muted tabular-nums">
                    {stageCandidates.length}
                  </span>
                </div>

                {stageCandidates.length === 0 ? (
                  <div className="px-5 py-4 text-xs text-text-muted">
                    No candidates in {stage.toLowerCase()}. Drag a card here or select this stage from
                    a candidate dropdown.
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {stageCandidates.map((candidate) => (
                      <article
                        key={candidate.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, candidate.id)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setActiveColumn(null);
                        }}
                        className={`px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-surface-hover/35 transition-colors cursor-grab active:cursor-grabbing ${
                          draggedId === candidate.id ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className="w-9 h-9 rounded-lg bg-surface-subtle border border-border text-xs font-semibold text-text-main flex items-center justify-center shrink-0"
                            aria-hidden="true"
                          >
                            {candidate.initials}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                              <h3 className="text-sm font-semibold text-text-main">
                                {candidate.name}
                              </h3>
                              <span
                                title="Illustrative advisory score — not sole basis for hiring decisions"
                                className="text-xs font-mono text-text-muted tabular-nums"
                              >
                                {candidate.sampleMatchScore}% sample match
                              </span>
                            </div>
                            <p className="text-xs text-text-muted">
                              {candidate.role} — {candidate.location}, {candidate.experience}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 shrink-0">
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={`stage-${candidate.id}`}
                              className="text-xs text-text-muted"
                            >
                              Stage
                            </label>
                            <select
                              id={`stage-${candidate.id}`}
                              value={candidate.status}
                              onChange={(e) =>
                                requestStageMove(candidate.id, e.target.value as PipelineStage)
                              }
                              className="h-9 px-2.5 rounded-md bg-bg border border-border text-xs text-text-main focus:border-primary"
                            >
                              {PIPELINE_STAGES.map((option) => (
                                <option key={option} value={option}>
                                  {option}
                                </option>
                              ))}
                            </select>
                          </div>
                          <Link
                            to={`/recruiter/candidate-performance?candidate=${encodeURIComponent(
                              candidate.id
                            )}`}
                            className="text-xs font-medium text-primary hover:underline whitespace-nowrap"
                          >
                            {candidate.hasEvaluation ? 'Review evaluation' : 'Open profile'}
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Confirmation Dialog for Offer / Hired / Rejected */}
      {pendingMove && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stage-confirm-title"
          onClick={() => setPendingMove(null)}
        >
          <div
            className="w-full max-w-md bg-surface border border-border rounded-xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="stage-confirm-title" className="text-lg font-semibold text-text-main">
                Confirm stage change
              </h2>
              <button
                type="button"
                onClick={() => setPendingMove(null)}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-sm text-text-muted leading-relaxed">
              Move <span className="font-medium text-text-main">{pendingMove.candidate.name}</span>{' '}
              from <span className="font-medium text-text-main">{pendingMove.candidate.status}</span>{' '}
              to <span className="font-medium text-text-main">{pendingMove.nextStage}</span>?
            </p>
            <p className="text-xs text-text-muted">
              Confirm that this transition reflects manual recruiter review and required approval
              steps. Changes are stored for this preview session only.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingMove(null)}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPendingMove}
                className={`px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer ${
                  pendingMove.nextStage === 'Rejected'
                    ? 'bg-danger hover:bg-danger/90'
                    : 'bg-primary hover:bg-primary-hover'
                }`}
              >
                Confirm move
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

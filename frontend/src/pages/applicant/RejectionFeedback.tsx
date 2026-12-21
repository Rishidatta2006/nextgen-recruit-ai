import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, RefreshCw } from 'lucide-react';
import { fetchRejectionFeedback } from '../../services/applicantService';
import { normalizeApiError } from '../../services/apiErrors';
import { useAuth } from '../../context/authContextValue';
import {
  formatNaiveDateTime,
  hasEvaluatedAtsScore,
  isRiskRejectionStage,
  RISK_WITHHELD_NOTICE,
  type RejectionFeedbackRecord,
} from '../../types/applicant';

function parsePositiveId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const num = Number.parseInt(raw, 10);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

const STAGE_LABEL_MAP: Record<string, string> = {
  ATS: 'Automated resume screening',
  EXAM: 'Technical assessment',
  INTERVIEW: 'Interview evaluation',
  FINAL: 'Final decision',
  RISK: 'Session review',
};

export default function RejectionFeedback() {
  const { applicationId } = useParams();
  const { user } = useAuth();
  const parsedId = parsePositiveId(applicationId);

  const [data, setData] = useState<RejectionFeedbackRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(parsedId !== null);
  const [error, setError] = useState<{ status: number | null; message: string } | null>(null);
  const requestIdRef = useRef(0);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (parsedId === null) {
        setData(null);
        setLoading(false);
        setError({ status: 400, message: 'Invalid application identifier.' });
        return;
      }

      const reqId = (requestIdRef.current += 1);
      setLoading(true);
      setError(null);

      try {
        const record = await fetchRejectionFeedback(parsedId, signal);
        if (signal?.aborted || requestIdRef.current !== reqId) return;
        setData(record);
      } catch (err) {
        if (signal?.aborted || requestIdRef.current !== reqId) return;
        const normalized = normalizeApiError(err, 'generic');
        setData(null);
        setError({
          status: normalized.status,
          message:
            normalized.status === 404
              ? 'Detailed feedback is not available for this application yet.'
              : normalized.status === 403
              ? 'You do not have permission to view feedback for this application.'
              : normalized.message,
        });
      } finally {
        if (!signal?.aborted && requestIdRef.current === reqId) {
          setLoading(false);
        }
      }
    },
    [parsedId]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timerId = window.setTimeout(() => {
      setData(null);
      void load(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [load, user?.user_id]);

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

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3">
          <div
            className="w-6 h-6 rounded-full border-2 border-border border-t-primary animate-spin"
            aria-label="Loading feedback"
          />
          <p className="text-sm text-text-muted">Loading feedback...</p>
        </div>
      ) : error ? (
        <section className="bg-surface/95 border border-border rounded-xl p-8 text-center space-y-4">
          <AlertCircle className="w-6 h-6 text-danger mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-text-main">
              {error.status === 404 ? 'Feedback unavailable' : 'Unable to load feedback'}
            </h1>
            <p className="text-sm text-text-muted max-w-md mx-auto">{error.message}</p>
          </div>
          <div className="flex items-center justify-center gap-3">
            {error.status !== 404 && error.status !== 403 && error.status !== 400 && (
              <button
                type="button"
                onClick={() => void load()}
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
      ) : data ? (
        (() => {
          const normalizedStage = data.rejection_explanation.rejection_stage.trim().toUpperCase();
          const isRiskStage = isRiskRejectionStage(data.rejection_explanation.rejection_stage);
          return (
        <div className="space-y-6">
          <div className="pb-6 border-b border-border space-y-2">
            <div className="text-xs font-medium text-text-muted">
              {STAGE_LABEL_MAP[normalizedStage] ??
                'Application feedback'}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main">
              Application feedback
            </h1>
            <p className="text-sm text-text-muted">
              {data.job_title} — {data.company}
              {data.applied_at ? `, applied ${formatNaiveDateTime(data.applied_at)}` : ''}
            </p>
          </div>

          <div
            role="note"
            className="rounded-lg border border-border bg-surface-subtle/70 px-4 py-3 text-xs text-text-muted leading-relaxed"
          >
            This summary was generated automatically as advisory feedback from recorded screening
            data. It is not a definitive judgment of your overall capabilities or character.
            {isRiskStage &&
              ' Automated session review signals cannot reliably assess integrity, trustworthiness, or character.'}
          </div>

          <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-2">
            <h2 className="text-base font-semibold text-text-main">Summary</h2>
            <p className="text-sm text-text-main leading-relaxed">
              {isRiskStage
                ? RISK_WITHHELD_NOTICE
                : data.rejection_explanation.main_reason}
            </p>
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-surface/95 border border-border rounded-xl p-5 space-y-1">
              <div className="text-xs font-medium text-text-muted">ATS screening score</div>
              <div className="text-xl font-bold font-mono text-text-main tabular-nums">
                {data.ats_score !== null && hasEvaluatedAtsScore(data)
                  ? `${Math.round(data.ats_score)}%`
                  : 'Pending / unavailable'}
              </div>
            </div>
            <div className="bg-surface/95 border border-border rounded-xl p-5 space-y-1">
              <div className="text-xs font-medium text-text-muted">Assessment score</div>
              <p className="text-xs text-text-muted leading-relaxed">
                Omitted here because the stored explanation does not record which assessment
                attempt generated it.
              </p>
            </div>
          </section>

          {!isRiskStage && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-2">
              <h2 className="text-base font-semibold text-text-main">Detailed explanation</h2>
              <p className="text-sm text-text-muted leading-relaxed whitespace-pre-line">
                {data.rejection_explanation.detailed_reason}
              </p>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.missing_skills.length > 0 && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Skills not matched</h2>
              <p className="text-sm text-text-muted">
                {data.rejection_explanation.missing_skills.join(', ')}
              </p>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.weak_areas.length > 0 && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Areas to strengthen</h2>
              <ul className="list-disc list-inside space-y-1.5 text-sm text-text-muted">
                {data.rejection_explanation.weak_areas.map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ul>
            </section>
          )}

          {data.required_skills.length > 0 && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-2">
              <h2 className="text-base font-semibold text-text-main">Role required skills</h2>
              <p className="text-sm text-text-muted">{data.required_skills.join(', ')}</p>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.improvement_suggestions.length > 0 && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Suggestions</h2>
              <ol className="list-decimal list-inside space-y-1.5 text-sm text-text-muted">
                {data.rejection_explanation.improvement_suggestions.map((item, idx) => (
                  <li key={`${idx}-${item}`}>{item}</li>
                ))}
              </ol>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.learning_roadmap.length > 0 && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Learning roadmap</h2>
              <ol className="list-decimal list-inside space-y-1.5 text-sm text-text-muted">
                {data.rejection_explanation.learning_roadmap.map((step, idx) => (
                  <li key={`${idx}-${step}`}>{step}</li>
                ))}
              </ol>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.resume_suggestions.length > 0 && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-3">
              <h2 className="text-base font-semibold text-text-main">Resume suggestions</h2>
              <ul className="list-disc list-inside space-y-1.5 text-sm text-text-muted">
                {data.rejection_explanation.resume_suggestions.map((tip, idx) => (
                  <li key={`${idx}-${tip}`}>{tip}</li>
                ))}
              </ul>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.reapply_advice && (
            <section className="bg-surface/95 border border-border rounded-xl p-6 space-y-2">
              <h2 className="text-base font-semibold text-text-main">Future applications</h2>
              <p className="text-sm text-text-muted leading-relaxed">
                {data.rejection_explanation.reapply_advice}
              </p>
            </section>
          )}

          {!isRiskStage && data.rejection_explanation.candidate_friendly_message && (
            <section className="bg-surface-subtle/60 border border-border rounded-xl p-6 space-y-2">
              <h2 className="text-sm font-semibold text-text-main">Closing note</h2>
              <p className="text-sm text-text-muted leading-relaxed">
                {data.rejection_explanation.candidate_friendly_message}
              </p>
            </section>
          )}
        </div>
          );
        })()
      ) : null}
    </div>
  );
}

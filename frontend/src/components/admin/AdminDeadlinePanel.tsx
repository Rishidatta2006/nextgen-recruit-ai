import { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import api from '../../services/api';
import { normalizeApiError } from '../../services/apiErrors';

interface AdminExamSessionRow {
  exam_id: number;
  application_id: number;
  status: string;
  assessment_phase: string;
  has_coding_phase: boolean;
  expires_at: string | null;
  extra_time_minutes: number;
}

function parseAdminExamSessions(raw: unknown): AdminExamSessionRow[] | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.success !== true || !Array.isArray(obj.data)) return null;
  const rows: AdminExamSessionRow[] = [];
  for (const item of obj.data) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.exam_id !== 'number' ||
      !Number.isSafeInteger(r.exam_id) ||
      r.exam_id <= 0 ||
      typeof r.application_id !== 'number' ||
      !Number.isSafeInteger(r.application_id) ||
      r.application_id <= 0 ||
      typeof r.status !== 'string' ||
      typeof r.assessment_phase !== 'string'
    ) {
      return null;
    }
    rows.push({
      exam_id: r.exam_id,
      application_id: r.application_id,
      status: r.status,
      assessment_phase: r.assessment_phase,
      has_coding_phase: r.has_coding_phase === true,
      expires_at: typeof r.expires_at === 'string' ? r.expires_at : null,
      extra_time_minutes:
        typeof r.extra_time_minutes === 'number' && Number.isInteger(r.extra_time_minutes) && r.extra_time_minutes >= 0
          ? r.extra_time_minutes
          : 0,
    });
  }
  return rows;
}

/**
 * Compact superadmin-only panel for listing assessment sessions and extending
 * deadlines via existing POST /exam/{exam_id}/extend-deadline.
 * Never exposes private accommodation reasons to recruiters or applicants.
 */
export function AdminDeadlinePanel() {
  const [sessions, setSessions] = useState<AdminExamSessionRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedExam, setSelectedExam] = useState<AdminExamSessionRow | null>(null);
  const [minutes, setMinutes] = useState('15');
  const [reason, setReason] = useState('');
  const [isAccommodation, setIsAccommodation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const submittingRef = useRef(false);

  const loadSessions = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.get('/exam/sessions', { signal });
      if (signal?.aborted) return;
      const parsed = parseAdminExamSessions(response.data);
      if (!parsed) {
        setError('Unexpected assessment sessions response.');
        return;
      }
      setSessions(parsed);
    } catch (err) {
      if (signal?.aborted) return;
      setError(normalizeApiError(err, 'generic').message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadSessions(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [loadSessions]);

  const handleExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExam || submittingRef.current) return;
    const parsedMinutes = Number.parseInt(minutes, 10);
    const trimmedReason = reason.trim();
    if (!Number.isInteger(parsedMinutes) || parsedMinutes < 1 || parsedMinutes > 240) {
      setActionMessage({ ok: false, text: 'Minutes must be an integer between 1 and 240.' });
      return;
    }
    if (!trimmedReason || trimmedReason.length > 300) {
      setActionMessage({ ok: false, text: 'Reason must be between 1 and 300 characters.' });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setActionMessage(null);
    try {
      await api.post(`/exam/${selectedExam.exam_id}/extend-deadline`, {
        minutes: parsedMinutes,
        reason: trimmedReason,
        is_accommodation: isAccommodation,
      });
      setActionMessage({
        ok: true,
        text: `Extended exam #${selectedExam.exam_id} by ${parsedMinutes} minute(s).`,
      });
      setSelectedExam(null);
      setReason('');
      setMinutes('15');
      setIsAccommodation(false);
      await loadSessions();
    } catch (err) {
      setActionMessage({ ok: false, text: normalizeApiError(err, 'generic').message });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <section className="bg-surface/95 border border-border rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-text-muted shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text-main">
            Assessment deadline management
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void loadSessions()}
          disabled={loading}
          aria-label="Refresh assessment sessions"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {actionMessage && (
        <p
          role={actionMessage.ok ? 'status' : 'alert'}
          className={`text-xs ${actionMessage.ok ? 'text-success' : 'text-danger'}`}
        >
          {actionMessage.text}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}

      {!error && !loading && sessions && sessions.length === 0 && (
        <p className="text-xs text-text-muted">No assessment sessions recorded.</p>
      )}

      {!error && sessions && sessions.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border text-text-muted">
                <th scope="col" className="py-2 pr-3">Exam</th>
                <th scope="col" className="py-2 pr-3">App</th>
                <th scope="col" className="py-2 pr-3">Status</th>
                <th scope="col" className="py-2 pr-3">Phase</th>
                <th scope="col" className="py-2 pr-3">Extra (m)</th>
                <th scope="col" className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sessions.map((s) => {
                const extendable =
                  (s.status === 'in_progress' || s.status === 'expired') &&
                  s.assessment_phase !== 'completed';
                return (
                  <tr key={s.exam_id}>
                    <td className="py-2 pr-3 font-mono text-text-main">#{s.exam_id}</td>
                    <td className="py-2 pr-3 font-mono text-text-muted">#{s.application_id}</td>
                    <td className="py-2 pr-3 text-text-main">{s.status}</td>
                    <td className="py-2 pr-3 text-text-muted">{s.assessment_phase}</td>
                    <td className="py-2 pr-3 font-mono text-text-muted">{s.extra_time_minutes}</td>
                    <td className="py-2 text-right">
                      {extendable ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedExam(s);
                            setActionMessage(null);
                          }}
                          className="text-primary font-medium hover:underline cursor-pointer"
                        >
                          Extend
                        </button>
                      ) : (
                        <span className="text-text-muted">Closed</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selectedExam && (
        <form
          onSubmit={(e) => void handleExtend(e)}
          className="rounded-lg border border-border bg-bg p-4 space-y-3 text-xs"
        >
          <div className="font-semibold text-text-main">
            Extend deadline for Exam #{selectedExam.exam_id}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-text-muted">Minutes (1–240)</span>
              <input
                type="number"
                min={1}
                max={240}
                required
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-border bg-surface text-text-main"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 text-text-main cursor-pointer">
              <input
                type="checkbox"
                checked={isAccommodation}
                onChange={(e) => setIsAccommodation(e.target.checked)}
              />
              <span>Accessibility accommodation</span>
            </label>
          </div>
          <label className="space-y-1 block">
            <span className="text-text-muted">
              Reason (private to superadmin audit log, max 300 chars)
            </span>
            <input
              type="text"
              maxLength={300}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Document technical interruption or accommodation..."
              className="w-full h-9 px-3 rounded-lg border border-border bg-surface text-text-main"
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-fg font-semibold hover:bg-primary-hover disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Extending...' : 'Confirm extension'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedExam(null)}
              disabled={submitting}
              className="px-3.5 py-1.5 rounded-lg border border-border bg-surface text-text-main hover:bg-surface-hover cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

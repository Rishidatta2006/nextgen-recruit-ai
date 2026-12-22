import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Eye, Plus, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { AdminCodingQuestionForm } from '../../components/admin/AdminCodingQuestionForm';
import { AdminCodingReviewDialog } from '../../components/admin/AdminCodingReviewDialog';
import { formatAccountCreatedAt, formatAdminCount } from '../../types/admin';
import {
  computeAdminCodingSummary,
  createEmptyCodingDraft,
  filterAdminCodingQuestions,
  formatCodingDifficultyLabel,
  formatCodingLanguageLabel,
  formatTimeLimitLabel,
  isCodingDraftDirty,
  SUPPORTED_CODING_LANGUAGES,
  type AdminCodingQuestion,
  type CodingContentFilter,
  type CodingCreateDraft,
  type CodingCreatePayload,
  type CodingDifficultyFilter,
  type CodingFieldErrors,
} from '../../types/adminCoding';
import {
  createAdminCodingQuestion,
  fetchAdminCodingQuestions,
  formatCodingApiError,
} from '../../services/adminCodingService';
import { isAdminRequestAborted } from '../../services/adminService';
import { SessionScopedUncertaintyStore } from '../../lib/adminUncertainty';

interface CodingUncertaintyMeta {
  sessionId: number;
  kind: 'uncertain' | 'post_create_refresh';
  message: string;
  refreshedAfterLock: boolean;
  createdQuestionId: number | null;
}

// Account- and session-scoped in-memory uncertainty metadata ONLY (keyed by
// user_id and opaque monotonic AuthContext sessionId — zero JWT derivation,
// zero draft text, zero hidden test cases, zero browser storage). Survives
// ordinary SPA route navigation; clears on sign-out, account switch, new login,
// or full page reload.
const codingUncertaintyStore = new SessionScopedUncertaintyStore<CodingUncertaintyMeta>();

function readUncertaintyMeta(userId: number | null, sessionId: number): CodingUncertaintyMeta | null {
  return codingUncertaintyStore.read(userId, sessionId);
}

function formatHiddenCaseCountLabel(count: number | null): string {
  if (count === null) return 'Malformed';
  if (count === 0) return '0 cases (unverified)';
  return count === 1 ? '1 case' : `${count} cases`;
}

interface NoticeBanner {
  sessionKey: string;
  tone: 'success' | 'warning' | 'error';
  message: string;
}

interface InspectDialogState {
  sessionKey: string;
  question: AdminCodingQuestion;
}

export function LiveCodingQuestions() {
  const { user, token, sessionId } = useAuth();
  const userId = user?.user_id ?? null;
  const sessionKey = `${userId ?? 'anon'}:${sessionId}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    rows: AdminCodingQuestion[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorState, setErrorState] = useState<{
    sessionKey: string;
    message: string;
  } | null>(null);
  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  const [search, setSearch] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<CodingDifficultyFilter>('all');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [contentFilter, setContentFilter] = useState<CodingContentFilter>('all');

  const [inspectDialog, setInspectDialog] = useState<InspectDialogState | null>(null);

  // Synced with module-level account-scoped metadata so uncertainty locks survive
  // normal route navigation without persisting drafts or hidden test cases.
  const [uncertaintyState, setUncertaintyState] = useState<{
    sessionKey: string;
    meta: CodingUncertaintyMeta | null;
  }>(() => ({
    sessionKey,
    meta: readUncertaintyMeta(userId, sessionId),
  }));

  // Session-scoped create-question draft (in-memory only; never stored in browser storage).
  const [createState, setCreateState] = useState<{
    sessionKey: string;
    open: boolean;
    draft: CodingCreateDraft;
    fieldErrors: CodingFieldErrors;
    submitting: boolean;
  }>({
    sessionKey,
    open: false,
    draft: createEmptyCodingDraft(),
    fieldErrors: {},
    submitting: false,
  });

  const abortRef = useRef<AbortController | null>(null);
  const reqIdRef = useRef(0);
  const mountedRef = useRef(true);
  const sessionKeyRef = useRef(sessionKey);
  const userIdRef = useRef(userId);
  const sessionIdRef = useRef(sessionId);
  const createInFlightRef = useRef(false);
  const createOpenerRef = useRef<HTMLElement | null>(null);
  const inspectOpenerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
    userIdRef.current = userId;
    sessionIdRef.current = sessionId;
    codingUncertaintyStore.prune(userId, sessionId);
  }, [sessionKey, userId, sessionId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const rows = useMemo(
    () => (snapshot?.sessionKey === sessionKey ? snapshot.rows : null),
    [snapshot, sessionKey]
  );
  const loadError = errorState?.sessionKey === sessionKey ? errorState.message : null;
  const activeNotice = notice?.sessionKey === sessionKey ? notice : null;
  const activeInspect = inspectDialog?.sessionKey === sessionKey ? inspectDialog : null;
  const activeUncertainty = useMemo(
    () =>
      uncertaintyState.sessionKey === sessionKey
        ? uncertaintyState.meta
        : readUncertaintyMeta(userId, sessionId),
    [uncertaintyState, sessionKey, userId, sessionId]
  );
  const activeCreate = useMemo(
    () =>
      createState.sessionKey === sessionKey
        ? createState
        : {
            sessionKey,
            open: false,
            draft: createEmptyCodingDraft(),
            fieldErrors: {},
            submitting: false,
          },
    [createState, sessionKey]
  );

  const isBusy = loading || refreshing;
  const isUncertainLock = activeUncertainty?.kind === 'uncertain';
  const isPostCreateRefreshLock = activeUncertainty?.kind === 'post_create_refresh';

  const setUncertaintyMeta = useCallback(
    (next: CodingUncertaintyMeta | null) => {
      const uid = userIdRef.current;
      const activeKey = sessionKeyRef.current;
      codingUncertaintyStore.set(uid, next);
      setUncertaintyState({ sessionKey: activeKey, meta: next });
    },
    []
  );

  const markUncertaintyRefreshed = useCallback(() => {
    const uid = userIdRef.current;
    const activeSessionId = sessionIdRef.current;
    const current = readUncertaintyMeta(uid, activeSessionId);
    if (!current) return;
    if (current.kind === 'post_create_refresh') {
      setUncertaintyMeta(null);
      return;
    }
    const updated: CodingUncertaintyMeta = {
      ...current,
      refreshedAfterLock: true,
    };
    setUncertaintyMeta(updated);
  }, [setUncertaintyMeta]);

  const loadQuestions = useCallback(
    async (options?: {
      isRefresh?: boolean;
      preserveNotice?: boolean;
    }): Promise<AdminCodingQuestion[] | null> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqId = ++reqIdRef.current;
      const activeKey = sessionKeyRef.current;

      if (options?.isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorState(null);
      if (!options?.preserveNotice) {
        setNotice(null);
      }

      try {
        const result = await fetchAdminCodingQuestions(controller.signal);
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return null;
        }
        setSnapshot({ sessionKey: activeKey, rows: result });
        setErrorState(null);
        markUncertaintyRefreshed();
        return result;
      } catch (err) {
        if (
          isAdminRequestAborted(err) ||
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return null;
        }
        const mapped = formatCodingApiError(err, 'list');
        if (mapped.kind === 'invalid') {
          setSnapshot(null);
        }
        setErrorState({ sessionKey: activeKey, message: mapped.message });
        return null;
      } finally {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeKey
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [markUncertaintyRefreshed]
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeKey = sessionKeyRef.current;

    fetchAdminCodingQuestions(controller.signal)
      .then((result) => {
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return;
        }
        setSnapshot({ sessionKey: activeKey, rows: result });
        setErrorState(null);
        setUncertaintyState({
          sessionKey: activeKey,
          meta: readUncertaintyMeta(userIdRef.current, sessionIdRef.current),
        });
      })
      .catch((err) => {
        if (
          isAdminRequestAborted(err) ||
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return;
        }
        const mapped = formatCodingApiError(err, 'list');
        if (mapped.kind === 'invalid') {
          setSnapshot(null);
        }
        setErrorState({ sessionKey: activeKey, message: mapped.message });
      })
      .finally(() => {
        if (
          mountedRef.current &&
          reqIdRef.current === reqId &&
          sessionKeyRef.current === activeKey
        ) {
          setLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [sessionKey]);

  const openCreateDialog = (trigger: HTMLElement | null) => {
    if (createInFlightRef.current || isPostCreateRefreshLock) return;
    createOpenerRef.current = trigger;
    const activeKey = sessionKeyRef.current;
    setCreateState((prev) =>
      prev.sessionKey === activeKey
        ? { ...prev, open: true, fieldErrors: {} }
        : {
            sessionKey: activeKey,
            open: true,
            draft: createEmptyCodingDraft(),
            fieldErrors: {},
            submitting: false,
          }
    );
  };

  const closeCreateDialog = useCallback(() => {
    if (createInFlightRef.current) return;
    const activeKey = sessionKeyRef.current;
    const currentLock = readUncertaintyMeta(userIdRef.current, sessionIdRef.current);
    const keepDraft = currentLock?.kind === 'uncertain';
    setCreateState((prev) =>
      prev.sessionKey === activeKey
        ? {
            ...prev,
            open: false,
            draft: keepDraft ? prev.draft : createEmptyCodingDraft(),
            fieldErrors: {},
          }
        : prev
    );
  }, []);

  const handleCreateSubmit = async (
    payload: CodingCreatePayload,
    uncertainAcknowledged: boolean
  ) => {
    if (createInFlightRef.current) return;
    const existingLock = readUncertaintyMeta(userIdRef.current, sessionIdRef.current);
    if (existingLock?.kind === 'post_create_refresh') return;
    if (
      existingLock?.kind === 'uncertain' &&
      !(existingLock.refreshedAfterLock && uncertainAcknowledged)
    ) {
      return;
    }

    const activeKey = sessionKeyRef.current;
    const activeSessionId = sessionIdRef.current;
    createInFlightRef.current = true;
    setNotice(null);
    setCreateState((prev) => ({
      ...(prev.sessionKey === activeKey ? prev : activeCreate),
      sessionKey: activeKey,
      submitting: true,
      fieldErrors: {},
    }));

    try {
      const created = await createAdminCodingQuestion(payload);
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

      // Confirmed 201 storage: clear draft immediately and close form.
      setCreateState({
        sessionKey: activeKey,
        open: false,
        draft: createEmptyCodingDraft(),
        fieldErrors: {},
        submitting: false,
      });

      const refreshed = await loadQuestions({
        isRefresh: true,
        preserveNotice: true,
      });

      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

      if (refreshed !== null) {
        setUncertaintyMeta(null);
        setNotice({
          sessionKey: activeKey,
          tone: 'success',
          message: `Coding question #${created.id} was saved to the question bank. It was not executed against any compiler or validated against a reference solution.`,
        });
      } else {
        // Distinguish confirmed storage from failed post-success refresh,
        // and block new creation until an authoritative refresh succeeds.
        const msg = `Coding question #${created.id} was saved on the server, but the updated directory could not be refreshed. Refresh the directory before creating another question to prevent accidental duplicates.`;
        setUncertaintyMeta({
          sessionId: activeSessionId,
          kind: 'post_create_refresh',
          message: msg,
          refreshedAfterLock: false,
          createdQuestionId: created.id,
        });
      }
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;
      const mapped = formatCodingApiError(err, 'create');

      if (mapped.kind === 'validation' || mapped.kind === 'rate_limit') {
        setCreateState((prev) => ({
          ...(prev.sessionKey === activeKey ? prev : activeCreate),
          sessionKey: activeKey,
          submitting: false,
          fieldErrors: {
            ...(mapped.fieldErrors ?? {}),
            form: mapped.message,
          },
        }));
        return;
      }

      if (mapped.kind === 'auth') {
        setCreateState((prev) => ({
          ...(prev.sessionKey === activeKey ? prev : activeCreate),
          sessionKey: activeKey,
          open: false,
          submitting: false,
        }));
        setNotice({ sessionKey: activeKey, tone: 'error', message: mapped.message });
        return;
      }

      // Uncertain outcome: keep draft in component state only, store lock metadata
      // (without question text, hidden test cases, or JWT contents) in session-scoped map.
      // Single authoritative uncertainty banner avoids duplicate alerts.
      setUncertaintyMeta({
        sessionId: activeSessionId,
        kind: 'uncertain',
        message: mapped.message,
        refreshedAfterLock: false,
        createdQuestionId: null,
      });
      setCreateState((prev) => ({
        ...(prev.sessionKey === activeKey ? prev : activeCreate),
        sessionKey: activeKey,
        submitting: false,
      }));
    } finally {
      createInFlightRef.current = false;
      if (mountedRef.current && sessionKeyRef.current === activeKey) {
        setCreateState((prev) =>
          prev.sessionKey === activeKey ? { ...prev, submitting: false } : prev
        );
      }
    }
  };

  const openInspectDialog = (question: AdminCodingQuestion, trigger: HTMLElement | null) => {
    inspectOpenerRef.current = trigger;
    setInspectDialog({
      sessionKey: sessionKeyRef.current,
      question: { ...question },
    });
  };

  const closeInspectDialog = useCallback(() => {
    setInspectDialog(null);
  }, []);

  const summary = useMemo(
    () => (rows ? computeAdminCodingSummary(rows) : null),
    [rows]
  );

  const filteredRows = useMemo(() => {
    if (!rows) return [];
    return filterAdminCodingQuestions(
      rows,
      search,
      difficultyFilter,
      languageFilter,
      contentFilter
    );
  }, [rows, search, difficultyFilter, languageFilter, contentFilter]);

  const hasFilters =
    search.trim().length > 0 ||
    difficultyFilter !== 'all' ||
    languageFilter !== 'all' ||
    contentFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setDifficultyFilter('all');
    setLanguageFilter('all');
    setContentFilter('all');
  };

  return (
    <div className="space-y-6" aria-busy={isBusy || activeCreate.submitting}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            Coding questions
          </h1>
          <p className="text-sm text-text-muted">
            Create and inspect coding questions stored in the exam database. Records are saved immediately without an approval step or automated code execution. Existing questions cannot be edited or deleted because historical coding submissions may reference them across databases.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadQuestions({ isRefresh: Boolean(rows) })}
            disabled={isBusy || activeCreate.submitting}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={(e) => openCreateDialog(e.currentTarget)}
            disabled={activeCreate.submitting || isPostCreateRefreshLock}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {isUncertainLock
                ? !activeUncertainty.refreshedAfterLock && isCodingDraftDirty(activeCreate.draft)
                  ? 'Review draft'
                  : 'Review creation lock'
                : 'Create question'}
            </span>
          </button>
        </div>
      </div>

      {activeUncertainty && (
        <div
          role="alert"
          className="rounded-xl border border-warning/50 bg-warning/5 px-4 py-3.5 text-sm text-text-main flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-warning" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <p className="font-semibold text-xs uppercase tracking-wide text-warning">
                {isPostCreateRefreshLock
                  ? 'Directory refresh required before creating another question'
                  : 'Creation confirmation pending'}
              </p>
              <p className="text-xs leading-relaxed text-text-main">
                {activeUncertainty.message}
                {isUncertainLock && activeUncertainty.refreshedAfterLock
                  ? ' Directory refreshed — open the creation dialog to review and acknowledge before resubmitting.'
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadQuestions({ isRefresh: Boolean(rows), preserveNotice: true })}
              disabled={isBusy || activeCreate.submitting}
              className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {refreshing ? 'Refreshing...' : 'Refresh directory'}
            </button>
            {isUncertainLock && (
              <button
                type="button"
                onClick={(e) => openCreateDialog(e.currentTarget)}
                disabled={activeCreate.submitting}
                className="h-8 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                Open review dialog
              </button>
            )}
          </div>
        </div>
      )}

      {activeNotice && (
        <div
          role={activeNotice.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            activeNotice.tone === 'error'
              ? 'border-danger/40 bg-danger/5 text-danger'
              : activeNotice.tone === 'warning'
              ? 'border-warning/40 bg-warning/5 text-text-main'
              : 'border-success/40 bg-success/5 text-text-main'
          }`}
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{activeNotice.message}</span>
        </div>
      )}

      {loadError && (
        <section
          role="alert"
          className="bg-surface border border-danger/35 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm"
        >
          <div className="flex items-start gap-2.5 text-danger min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <p className="font-semibold">{loadError}</p>
              {rows && (
                <p className="text-xs text-text-muted">
                  Showing the previously loaded snapshot below until refresh succeeds.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadQuestions({ isRefresh: Boolean(rows) })}
            disabled={isBusy}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 whitespace-nowrap shrink-0 w-fit cursor-pointer"
          >
            Retry
          </button>
        </section>
      )}

      {summary && (
        <section
          aria-label="Coding question bank summary"
          className="bg-surface/95 border border-border rounded-xl px-5 py-4"
        >
          <dl className="flex flex-wrap gap-x-7 gap-y-3 text-sm">
            <div>
              <dt className="text-xs text-text-muted">Total returned</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.total)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Easy</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.easy)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Medium</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.medium)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Hard</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.hard)}
              </dd>
            </div>
            {summary.invalid_content > 0 && (
              <div>
                <dt className="text-xs text-text-muted">Legacy invalid content</dt>
                <dd className="font-mono font-semibold text-warning tabular-nums">
                  {formatAdminCount(summary.invalid_content)}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {rows && rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 min-w-0">
            <div className="relative flex-1 max-w-md min-w-0">
              <label htmlFor="coding-search" className="sr-only">
                Search coding questions by title, description, or ID
              </label>
              <Search
                className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="coding-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, description, or ID..."
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
              <div className="relative w-full min-w-0">
                <label htmlFor="coding-difficulty-filter" className="sr-only">
                  Filter coding questions by difficulty
                </label>
                <select
                  id="coding-difficulty-filter"
                  name="difficultyFilter"
                  value={difficultyFilter}
                  onChange={(e) => setDifficultyFilter(e.target.value as CodingDifficultyFilter)}
                  className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                >
                  <option value="all">All difficulties</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
                <ChevronDown
                  className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>

              <div className="relative w-full min-w-0">
                <label htmlFor="coding-language-filter" className="sr-only">
                  Filter coding questions by language
                </label>
                <select
                  id="coding-language-filter"
                  name="languageFilter"
                  value={languageFilter}
                  onChange={(e) => setLanguageFilter(e.target.value)}
                  className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                >
                  <option value="all">All languages</option>
                  {SUPPORTED_CODING_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {formatCodingLanguageLabel(lang)}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>

              <div className="relative w-full min-w-0">
                <label htmlFor="coding-content-filter" className="sr-only">
                  Filter coding questions by content validity
                </label>
                <select
                  id="coding-content-filter"
                  name="contentFilter"
                  value={contentFilter}
                  onChange={(e) => setContentFilter(e.target.value as CodingContentFilter)}
                  className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                >
                  <option value="all">All records</option>
                  <option value="valid">Valid structure</option>
                  <option value="invalid">Invalid legacy content</option>
                </select>
                <ChevronDown
                  className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 text-xs text-text-muted">
            <span className="font-mono tabular-nums">
              Showing {filteredRows.length} of {rows.length}
            </span>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="font-medium text-primary hover:underline whitespace-nowrap cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      )}

      {loading && !rows && (
        <div
          role="status"
          aria-live="polite"
          className="bg-surface/95 border border-border rounded-xl p-8 text-sm text-text-muted"
        >
          Loading coding questions...
        </div>
      )}

      {refreshing && rows && (
        <p role="status" aria-live="polite" className="text-xs text-text-muted">
          Refreshing coding questions...
        </p>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No coding questions yet</h2>
          <p className="text-sm text-text-muted">
            Create a coding question to start populating the exam question bank.
          </p>
        </div>
      )}

      {rows && rows.length > 0 && filteredRows.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">
            No coding questions match the current filters
          </h2>
          <p className="text-sm text-text-muted">
            Adjust or reset your search, difficulty, language, or content filters. Hidden test-case contents are intentionally excluded from directory search.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="h-9 px-3.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover whitespace-nowrap cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      )}

      {filteredRows.length > 0 && (
        <>
          <div className="hidden lg:block bg-surface/95 border border-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle/50 text-xs font-medium text-text-muted">
                    <th scope="col" className="py-3 px-4">ID</th>
                    <th scope="col" className="py-3 px-4">Question</th>
                    <th scope="col" className="py-3 px-4">Difficulty</th>
                    <th scope="col" className="py-3 px-4">Languages</th>
                    <th scope="col" className="py-3 px-4">Time limit</th>
                    <th scope="col" className="py-3 px-4">Hidden tests</th>
                    <th scope="col" className="py-3 px-4">Created</th>
                    <th scope="col" className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {filteredRows.map((q) => {
                    const excerpt =
                      q.description.length > 120
                        ? `${q.description.slice(0, 120)}…`
                        : q.description;
                    return (
                      <tr key={q.id} className="hover:bg-surface-hover/40 transition-colors align-top">
                        <td className="py-3.5 px-4 font-mono text-xs text-text-muted whitespace-nowrap tabular-nums">
                          #{q.id}
                        </td>
                        <td className="py-3.5 px-4 max-w-sm">
                          <p className="font-medium text-text-main break-words">
                            {q.title || 'Untitled question'}
                          </p>
                          <p className="text-xs text-text-muted whitespace-pre-wrap break-words mt-0.5 leading-relaxed">
                            {excerpt || 'Empty description'}
                          </p>
                          {q.content_issues.length > 0 && (
                            <p className="text-xs text-warning mt-1">
                              Invalid legacy content ({q.content_issues.length}{' '}
                              {q.content_issues.length === 1 ? 'issue' : 'issues'})
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-main whitespace-nowrap">
                          {formatCodingDifficultyLabel(q.difficulty)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-main max-w-[180px] break-words">
                          {q.effective_languages.length > 0
                            ? q.effective_languages.map((l) => formatCodingLanguageLabel(l)).join(', ')
                            : 'None / invalid'}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-xs text-text-main whitespace-nowrap tabular-nums">
                          {formatTimeLimitLabel(q.time_limit)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-muted whitespace-nowrap">
                          {formatHiddenCaseCountLabel(q.hidden_test_case_count)}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-muted whitespace-nowrap">
                          {formatAccountCreatedAt(q.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => openInspectDialog(q, e.currentTarget)}
                            className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>Inspect</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:hidden space-y-3">
            {filteredRows.map((q) => {
              const excerpt =
                q.description.length > 160
                  ? `${q.description.slice(0, 160)}…`
                  : q.description;
              return (
                <article
                  key={q.id}
                  className="bg-surface/95 border border-border rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <span className="font-mono text-xs text-text-muted">#{q.id}</span>
                      <h2 className="text-sm font-semibold text-text-main break-words">
                        {q.title || 'Untitled question'}
                      </h2>
                    </div>
                    <span className="text-xs font-medium text-text-main border border-border bg-surface-subtle rounded-md px-2 py-0.5 whitespace-nowrap shrink-0">
                      {formatCodingDifficultyLabel(q.difficulty)}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted whitespace-pre-wrap break-words leading-relaxed">
                    {excerpt || 'Empty description'}
                  </p>
                  <dl className="grid grid-cols-1 gap-1 text-xs border-t border-border pt-2.5">
                    <div>
                      <dt className="text-text-muted inline">Languages: </dt>
                      <dd className="text-text-main inline break-words">
                        {q.effective_languages.length > 0
                          ? q.effective_languages.map((l) => formatCodingLanguageLabel(l)).join(', ')
                          : 'None / invalid'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted inline">Time limit: </dt>
                      <dd className="text-text-main font-mono inline">
                        {formatTimeLimitLabel(q.time_limit)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted inline">Hidden tests: </dt>
                      <dd className="text-text-main inline">
                        {formatHiddenCaseCountLabel(q.hidden_test_case_count)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-muted inline">Created: </dt>
                      <dd className="text-text-main inline">
                        {formatAccountCreatedAt(q.created_at)}
                      </dd>
                    </div>
                  </dl>
                  {q.content_issues.length > 0 && (
                    <p className="text-xs text-warning">
                      Invalid legacy content ({q.content_issues.length}{' '}
                      {q.content_issues.length === 1 ? 'issue' : 'issues'}) — not marked ready for execution.
                    </p>
                  )}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={(e) => openInspectDialog(q, e.currentTarget)}
                      className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Inspect</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Editing, deletion, archival, approval, and bulk export are disabled because historical coding submissions may reference question IDs across databases without foreign-key enforcement. Hidden test-case contents are omitted from compact directory rows and search queries; open an individual question inside this authorized administrator view to inspect stored cases. Uncertainty lock metadata is scoped to the current in-memory authenticated session without deriving from JWT contents or storing drafts or hidden test cases in browser storage; it survives normal in-app navigation and clears on sign-out, account switch, or a full page reload.
      </p>

      {activeCreate.open && (
        <AdminCodingQuestionForm
          draft={activeCreate.draft}
          fieldErrors={activeCreate.fieldErrors}
          submitting={activeCreate.submitting}
          uncertainLocked={isUncertainLock}
          uncertainMessage={activeUncertainty?.message ?? null}
          refreshedAfterLock={Boolean(activeUncertainty?.refreshedAfterLock)}
          refreshingList={refreshing}
          openerRef={createOpenerRef}
          fallbackFocusRef={headingRef}
          onChangeDraft={(draft) =>
            setCreateState((prev) => ({
              ...(prev.sessionKey === sessionKey ? prev : activeCreate),
              sessionKey,
              draft,
            }))
          }
          onChangeFieldErrors={(fieldErrors) =>
            setCreateState((prev) => ({
              ...(prev.sessionKey === sessionKey ? prev : activeCreate),
              sessionKey,
              fieldErrors,
            }))
          }
          onSubmit={(payload, ack) => void handleCreateSubmit(payload, ack)}
          onClose={closeCreateDialog}
          onRefreshList={() =>
            void loadQuestions({
              isRefresh: true,
              preserveNotice: true,
            })
          }
        />
      )}

      {activeInspect && (
        <AdminCodingReviewDialog
          question={activeInspect.question}
          sessionKey={sessionKey}
          openerRef={inspectOpenerRef}
          fallbackFocusRef={headingRef}
          onClose={closeInspectDialog}
        />
      )}
    </div>
  );
}

export default LiveCodingQuestions;

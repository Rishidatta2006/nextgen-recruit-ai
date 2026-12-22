import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Eye, Plus, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../../context/authContextValue';
import { StatusLabel } from '../../components/applicant/StatusBadge';
import { AdminMcqQuestionForm } from '../../components/admin/AdminMcqQuestionForm';
import { AdminMcqReviewDialog } from '../../components/admin/AdminMcqReviewDialog';
import { formatAccountCreatedAt, formatAdminCount } from '../../types/admin';
import {
  canApproveMcqQuestion,
  classifyMcqValidationStatus,
  computeAdminMcqSummary,
  createEmptyMcqDraft,
  filterAdminMcqQuestions,
  formatMcqDifficultyLabel,
  getAvailableMcqSkills,
  isMcqDraftDirty,
  type AdminMcqQuestion,
  type McqCreateDraft,
  type McqCreatePayload,
  type McqDifficultyFilter,
  type McqFieldErrors,
  type McqStatusFilter,
} from '../../types/adminMcq';
import {
  approveAdminMcqQuestion,
  createAdminMcqQuestion,
  fetchAdminMcqQuestions,
  formatMcqApiError,
} from '../../services/adminMcqService';
import { isAdminRequestAborted } from '../../services/adminService';
import { SessionScopedUncertaintyStore } from '../../lib/adminUncertainty';

interface LockedReviewState {
  kind: 'conflict' | 'uncertain' | 'succeeded_refresh_failed' | 'stale_refresh_failed';
  message: string;
}

interface ReviewDialogState {
  sessionKey: string;
  question: AdminMcqQuestion;
  mode: 'details' | 'approve';
  errorMessage: string | null;
}

interface NoticeBanner {
  sessionKey: string;
  tone: 'success' | 'warning' | 'error';
  message: string;
}

interface McqUncertaintyMeta {
  sessionId: number;
  kind: 'uncertain' | 'post_create_refresh';
  message: string;
  refreshedAfterLock: boolean;
  createdQuestionId: number | null;
}

// Account- and session-scoped in-memory uncertainty metadata ONLY (keyed by
// user_id and opaque monotonic AuthContext sessionId — zero JWT derivation,
// zero question text, options, answer keys, drafts, or browser storage).
const mcqUncertaintyStore = new SessionScopedUncertaintyStore<McqUncertaintyMeta>();

function readMcqUncertaintyMeta(
  userId: number | null,
  sessionId: number
): McqUncertaintyMeta | null {
  return mcqUncertaintyStore.read(userId, sessionId);
}

export function LiveQuestionBank() {
  const { user, token, sessionId } = useAuth();
  const userId = user?.user_id ?? null;
  const sessionKey = `${userId ?? 'anon'}:${sessionId}:${token ?? ''}`;

  const [snapshot, setSnapshot] = useState<{
    sessionKey: string;
    rows: AdminMcqQuestion[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorState, setErrorState] = useState<{
    sessionKey: string;
    message: string;
  } | null>(null);
  const [notice, setNotice] = useState<NoticeBanner | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<McqStatusFilter>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<McqDifficultyFilter>('all');
  const [skillFilter, setSkillFilter] = useState('all');

  const [reviewDialog, setReviewDialog] = useState<ReviewDialogState | null>(null);
  const [approvingId, setApprovingId] = useState<number | null>(null);
  const [lockedReviews, setLockedReviews] = useState<{
    sessionKey: string;
    records: Record<number, LockedReviewState>;
  }>({ sessionKey, records: {} });

  const [uncertaintyState, setUncertaintyState] = useState<{
    sessionKey: string;
    meta: McqUncertaintyMeta | null;
  }>(() => ({
    sessionKey,
    meta: readMcqUncertaintyMeta(userId, sessionId),
  }));

  // Session-scoped create-question draft (in-memory only; never stored in browser storage).
  const [createState, setCreateState] = useState<{
    sessionKey: string;
    open: boolean;
    draft: McqCreateDraft;
    fieldErrors: McqFieldErrors;
    submitting: boolean;
  }>({
    sessionKey,
    open: false,
    draft: createEmptyMcqDraft(),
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
  const approveInFlightRef = useRef(false);
  const createOpenerRef = useRef<HTMLElement | null>(null);
  const reviewOpenerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
    userIdRef.current = userId;
    sessionIdRef.current = sessionId;
    mcqUncertaintyStore.prune(userId, sessionId);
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
  const activeReviewDialog = reviewDialog?.sessionKey === sessionKey ? reviewDialog : null;
  const activeLocks = useMemo(
    () => (lockedReviews.sessionKey === sessionKey ? lockedReviews.records : {}),
    [lockedReviews, sessionKey]
  );
  const activeUncertainty = useMemo(
    () =>
      uncertaintyState.sessionKey === sessionKey
        ? uncertaintyState.meta
        : readMcqUncertaintyMeta(userId, sessionId),
    [uncertaintyState, sessionKey, userId, sessionId]
  );
  const isUncertainLock = activeUncertainty?.kind === 'uncertain';
  const isPostCreateRefreshLock = activeUncertainty?.kind === 'post_create_refresh';

  const activeCreate = useMemo(
    () =>
      createState.sessionKey === sessionKey
        ? createState
        : {
            sessionKey,
            open: false,
            draft: createEmptyMcqDraft(),
            fieldErrors: {},
            submitting: false,
          },
    [createState, sessionKey]
  );
  const isBusy = loading || refreshing;

  const setMcqUncertaintyMeta = useCallback((next: McqUncertaintyMeta | null) => {
    const uid = userIdRef.current;
    const activeKey = sessionKeyRef.current;
    mcqUncertaintyStore.set(uid, next);
    setUncertaintyState({ sessionKey: activeKey, meta: next });
  }, []);

  const markMcqUncertaintyRefreshed = useCallback(() => {
    const current = readMcqUncertaintyMeta(userIdRef.current, sessionIdRef.current);
    if (!current) return;
    if (current.kind === 'post_create_refresh') {
      setMcqUncertaintyMeta(null);
      return;
    }
    setMcqUncertaintyMeta({
      ...current,
      refreshedAfterLock: true,
    });
  }, [setMcqUncertaintyMeta]);

  const lockReview = useCallback((questionId: number, state: LockedReviewState) => {
    const activeKey = sessionKeyRef.current;
    setLockedReviews((prev) => ({
      sessionKey: activeKey,
      records: {
        ...(prev.sessionKey === activeKey ? prev.records : {}),
        [questionId]: state,
      },
    }));
  }, []);

  const loadQuestions = useCallback(
    async (options?: {
      isRefresh?: boolean;
      preserveNotice?: boolean;
    }): Promise<AdminMcqQuestion[] | null> => {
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
        const result = await fetchAdminMcqQuestions(controller.signal);
        if (
          !mountedRef.current ||
          reqIdRef.current !== reqId ||
          sessionKeyRef.current !== activeKey
        ) {
          return null;
        }
        setSnapshot({ sessionKey: activeKey, rows: result });
        setErrorState(null);
        setLockedReviews({ sessionKey: activeKey, records: {} });
        markMcqUncertaintyRefreshed();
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
        const mapped = formatMcqApiError(err, 'list');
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
    [markMcqUncertaintyRefreshed]
  );

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++reqIdRef.current;
    const activeKey = sessionKeyRef.current;

    fetchAdminMcqQuestions(controller.signal)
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
        setLockedReviews({ sessionKey: activeKey, records: {} });
        setUncertaintyState({
          sessionKey: activeKey,
          meta: readMcqUncertaintyMeta(userIdRef.current, sessionIdRef.current),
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
        const mapped = formatMcqApiError(err, 'list');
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
    if (createInFlightRef.current || approveInFlightRef.current || isPostCreateRefreshLock) return;
    createOpenerRef.current = trigger;
    const activeKey = sessionKeyRef.current;
    setCreateState((prev) =>
      prev.sessionKey === activeKey
        ? { ...prev, open: true, fieldErrors: {} }
        : {
            sessionKey: activeKey,
            open: true,
            draft: createEmptyMcqDraft(),
            fieldErrors: {},
            submitting: false,
          }
    );
  };

  const closeCreateDialog = useCallback(() => {
    if (createInFlightRef.current) return;
    const activeKey = sessionKeyRef.current;
    const keepDraft = readMcqUncertaintyMeta(userIdRef.current, sessionIdRef.current)?.kind === 'uncertain';
    setCreateState((prev) =>
      prev.sessionKey === activeKey
        ? {
            ...prev,
            open: false,
            draft: keepDraft ? prev.draft : createEmptyMcqDraft(),
            fieldErrors: {},
          }
        : prev
    );
  }, []);

  const handleCreateSubmit = async (
    payload: McqCreatePayload,
    uncertainAcknowledged: boolean
  ) => {
    if (createInFlightRef.current) return;
    const existingLock = readMcqUncertaintyMeta(userIdRef.current, sessionIdRef.current);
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
      const created = await createAdminMcqQuestion(payload);
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

      setCreateState({
        sessionKey: activeKey,
        open: false,
        draft: createEmptyMcqDraft(),
        fieldErrors: {},
        submitting: false,
      });

      const refreshed = await loadQuestions({
        isRefresh: true,
        preserveNotice: true,
      });

      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

      if (refreshed !== null) {
        setMcqUncertaintyMeta(null);
        setNotice({
          sessionKey: activeKey,
          tone: 'success',
          message: `Question #${created.question_id} created with status "${created.validation_status ?? 'pending'}". It is not automatically approved and requires separate explicit approval before use.`,
        });
      } else {
        const msg = `Question #${created.question_id} was created on the server, but the updated question list could not be refreshed. Refresh the question bank before creating another question to prevent accidental duplicates.`;
        setMcqUncertaintyMeta({
          sessionId: activeSessionId,
          kind: 'post_create_refresh',
          message: msg,
          refreshedAfterLock: false,
          createdQuestionId: created.question_id,
        });
      }
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;
      const mapped = formatMcqApiError(err, 'create');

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

      // Single authoritative uncertainty banner (no duplicate notice banner).
      setMcqUncertaintyMeta({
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

  const openReviewDialog = (
    question: AdminMcqQuestion,
    mode: 'details' | 'approve',
    trigger: HTMLElement | null
  ) => {
    if (approveInFlightRef.current || activeLocks[question.question_id]) return;
    reviewOpenerRef.current = trigger;
    setReviewDialog({
      sessionKey: sessionKeyRef.current,
      question: { ...question },
      mode,
      errorMessage: null,
    });
  };

  const closeReviewDialog = useCallback(() => {
    if (approveInFlightRef.current) return;
    setReviewDialog(null);
  }, []);

  const handleConfirmApprove = async () => {
    if (approveInFlightRef.current || !activeReviewDialog) return;
    const target = activeReviewDialog.question;
    const activeKey = sessionKeyRef.current;

    if (!canApproveMcqQuestion(target)) {
      setReviewDialog((prev) =>
        prev && prev.sessionKey === activeKey
          ? { ...prev, errorMessage: 'This question is not eligible for approval.' }
          : prev
      );
      return;
    }

    approveInFlightRef.current = true;
    setApprovingId(target.question_id);
    setNotice(null);

    try {
      await approveAdminMcqQuestion(target.question_id);
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

      setReviewDialog(null);
      lockReview(target.question_id, {
        kind: 'succeeded_refresh_failed',
        message: 'Approval recorded; refreshing question bank...',
      });

      const refreshed = await loadQuestions({
        isRefresh: true,
        preserveNotice: true,
      });

      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

      if (refreshed !== null) {
        setNotice({
          sessionKey: activeKey,
          tone: 'success',
          message: `Question #${target.question_id} approved. Authoritative question counts have been refreshed.`,
        });
      } else {
        lockReview(target.question_id, {
          kind: 'succeeded_refresh_failed',
          message:
            'Approval was recorded on the server, but the updated list could not be loaded. Refresh to verify.',
        });
        setNotice({
          sessionKey: activeKey,
          tone: 'warning',
          message: `Question #${target.question_id} was approved on the server, but the updated question list could not be refreshed. Use Refresh to verify.`,
        });
      }
    } catch (err) {
      if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;
      const mapped = formatMcqApiError(err, 'approve');

      if (mapped.kind === 'rate_limit') {
        setReviewDialog((prev) =>
          prev && prev.sessionKey === activeKey
            ? { ...prev, errorMessage: mapped.message }
            : prev
        );
        return;
      }

      if (mapped.kind === 'auth') {
        setReviewDialog(null);
        setNotice({ sessionKey: activeKey, tone: 'error', message: mapped.message });
        return;
      }

      setReviewDialog(null);
      if (mapped.lockAction) {
        lockReview(target.question_id, {
          kind: mapped.kind === 'conflict' ? 'conflict' : 'uncertain',
          message: mapped.message,
        });
      }

      if (mapped.requiresRefresh) {
        const refreshed = await loadQuestions({
          isRefresh: true,
          preserveNotice: true,
        });
        if (!mountedRef.current || sessionKeyRef.current !== activeKey) return;

        if (refreshed !== null) {
          setNotice({
            sessionKey: activeKey,
            tone: 'warning',
            message: `Question #${target.question_id}: ${mapped.message} The question bank has been refreshed.`,
          });
        } else {
          lockReview(target.question_id, {
            kind: mapped.kind === 'conflict' ? 'stale_refresh_failed' : 'uncertain',
            message:
              'Authoritative refresh failed. This review remains locked until you successfully refresh.',
          });
          setNotice({
            sessionKey: activeKey,
            tone: 'error',
            message: `Question #${target.question_id}: ${mapped.message} Automatic refresh also failed, so this review remains locked until you refresh.`,
          });
        }
      } else {
        setNotice({
          sessionKey: activeKey,
          tone: 'error',
          message: `Question #${target.question_id}: ${mapped.message}`,
        });
      }
    } finally {
      approveInFlightRef.current = false;
      if (mountedRef.current) {
        setApprovingId(null);
      }
    }
  };

  const summary = useMemo(
    () => (rows ? computeAdminMcqSummary(rows) : null),
    [rows]
  );

  const availableSkills = useMemo(
    () => getAvailableMcqSkills(rows ?? []),
    [rows]
  );

  const filteredRows = useMemo(() => {
    if (!rows) return [];
    return filterAdminMcqQuestions(rows, search, statusFilter, difficultyFilter, skillFilter);
  }, [rows, search, statusFilter, difficultyFilter, skillFilter]);

  const hasFilters =
    search.trim().length > 0 ||
    statusFilter !== 'all' ||
    difficultyFilter !== 'all' ||
    skillFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setDifficultyFilter('all');
    setSkillFilter('all');
  };

  return (
    <div className="space-y-6" aria-busy={isBusy || approvingId !== null || activeCreate.submitting}>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div className="space-y-1 min-w-0">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="text-2xl sm:text-3xl font-bold tracking-tight text-text-main focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            MCQ question bank
          </h1>
          <p className="text-sm text-text-muted">
            Create pending MCQ questions and explicitly approve valid pending records. Existing questions cannot be edited or deleted because assessments may reference them across databases.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadQuestions({ isRefresh: Boolean(rows) })}
            disabled={isBusy || approvingId !== null || activeCreate.submitting}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-border bg-surface text-sm font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={(e) => openCreateDialog(e.currentTarget)}
            disabled={approvingId !== null || activeCreate.submitting || isPostCreateRefreshLock}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-fg text-sm font-semibold hover:bg-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {isUncertainLock
                ? !activeUncertainty.refreshedAfterLock && isMcqDraftDirty(activeCreate.draft)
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
                  ? ' Question bank refreshed — open the creation dialog to review and acknowledge before resubmitting.'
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
              {refreshing ? 'Refreshing...' : 'Refresh question bank'}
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
          aria-label="Question bank summary"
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
              <dt className="text-xs text-text-muted">Pending</dt>
              <dd className="font-mono font-semibold text-text-main tabular-nums">
                {formatAdminCount(summary.pending)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Approved</dt>
              <dd className="font-mono font-semibold text-success tabular-nums">
                {formatAdminCount(summary.approved)}
              </dd>
            </div>
            {summary.other_status > 0 && (
              <div>
                <dt className="text-xs text-text-muted">Other status</dt>
                <dd className="font-mono font-semibold text-text-muted tabular-nums">
                  {formatAdminCount(summary.other_status)}
                </dd>
              </div>
            )}
            {summary.invalid_content > 0 && (
              <div>
                <dt className="text-xs text-text-muted">Legacy invalid content</dt>
                <dd className="font-mono font-semibold text-warning tabular-nums">
                  {formatAdminCount(summary.invalid_content)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-text-muted">Easy / Medium / Hard</dt>
              <dd className="font-mono text-text-main tabular-nums">
                {summary.easy} / {summary.medium} / {summary.hard}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {rows && rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 min-w-0">
            <div className="relative flex-1 max-w-md min-w-0">
              <label htmlFor="mcq-search" className="sr-only">
                Search MCQ questions
              </label>
              <Search
                className="w-4 h-4 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="mcq-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search question text, skill, topic, or ID..."
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
              <div className="relative w-full min-w-0">
                <label htmlFor="mcq-status-filter" className="sr-only">
                  Filter questions by validation status
                </label>
                <select
                  id="mcq-status-filter"
                  name="statusFilter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as McqStatusFilter)}
                  className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                >
                  <option value="all">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="invalid">Invalid legacy content</option>
                  <option value="other">Other / unrecognized</option>
                </select>
                <ChevronDown
                  className="w-4 h-4 text-text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>

              <div className="relative w-full min-w-0">
                <label htmlFor="mcq-difficulty-filter" className="sr-only">
                  Filter questions by difficulty
                </label>
                <select
                  id="mcq-difficulty-filter"
                  name="difficultyFilter"
                  value={difficultyFilter}
                  onChange={(e) => setDifficultyFilter(e.target.value as McqDifficultyFilter)}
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
                <label htmlFor="mcq-skill-filter" className="sr-only">
                  Filter questions by skill tag
                </label>
                <select
                  id="mcq-skill-filter"
                  name="skillFilter"
                  value={skillFilter}
                  onChange={(e) => setSkillFilter(e.target.value)}
                  className="w-full max-w-full h-10 pl-3 pr-9 rounded-lg bg-surface border border-border text-sm text-text-main focus:border-primary appearance-none truncate"
                >
                  <option value="all">All skills</option>
                  {availableSkills.map((skill) => (
                    <option key={skill} value={skill}>
                      {skill}
                    </option>
                  ))}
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
          Loading MCQ question bank...
        </div>
      )}

      {refreshing && rows && (
        <p role="status" aria-live="polite" className="text-xs text-text-muted">
          Refreshing MCQ question bank...
        </p>
      )}

      {rows && rows.length === 0 && !loadError && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">No MCQ questions yet</h2>
          <p className="text-sm text-text-muted">
            Create a pending MCQ question to start populating the question bank.
          </p>
        </div>
      )}

      {rows && rows.length > 0 && filteredRows.length === 0 && (
        <div className="bg-surface/95 border border-border rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-text-main">
            No questions match the current filters
          </h2>
          <p className="text-sm text-text-muted">
            Adjust or reset your search, status, difficulty, or skill filters.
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
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Question</th>
                    <th className="py-3 px-4">Skill / Topic</th>
                    <th className="py-3 px-4">Difficulty</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Created</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-sm">
                  {filteredRows.map((q) => {
                    const statusInfo = classifyMcqValidationStatus(q.validation_status);
                    const canApprove = canApproveMcqQuestion(q);
                    const locked = activeLocks[q.question_id];
                    const busy = approvingId !== null;
                    const excerpt =
                      q.question_text.length > 140
                        ? `${q.question_text.slice(0, 140)}…`
                        : q.question_text;

                    return (
                      <tr key={q.question_id} className="hover:bg-surface-hover/40 transition-colors align-top">
                        <td className="py-3.5 px-4 font-mono text-xs text-text-muted whitespace-nowrap tabular-nums">
                          #{q.question_id}
                        </td>
                        <td className="py-3.5 px-4 max-w-md">
                          <p className="text-text-main whitespace-pre-wrap break-words leading-relaxed">
                            {excerpt || 'Empty question text'}
                          </p>
                          {q.created_by !== null && (
                            <p className="text-[11px] font-mono text-text-muted mt-1">
                              Creator ID #{q.created_by}
                            </p>
                          )}
                          {q.content_issues.length > 0 && (
                            <p className="text-xs text-warning mt-1">
                              Invalid legacy content ({q.content_issues.length}{' '}
                              {q.content_issues.length === 1 ? 'issue' : 'issues'})
                            </p>
                          )}
                          {locked && (
                            <p className="text-xs text-warning mt-1">Locked: {locked.message}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-[180px]">
                          <div className="text-text-main break-words">
                            {q.skill_tag || 'Not provided'}
                          </div>
                          {q.topic && (
                            <div className="text-xs text-text-muted break-words mt-0.5">
                              {q.topic}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-main whitespace-nowrap">
                          {formatMcqDifficultyLabel(q.difficulty_level)}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusLabel status={statusInfo.label} />
                        </td>
                        <td className="py-3.5 px-4 text-xs text-text-muted whitespace-nowrap">
                          {formatAccountCreatedAt(q.created_at)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={(e) => openReviewDialog(q, 'details', e.currentTarget)}
                              disabled={Boolean(locked) || busy}
                              className="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>Inspect</span>
                            </button>
                            {canApprove && (
                              <button
                                type="button"
                                onClick={(e) => openReviewDialog(q, 'approve', e.currentTarget)}
                                disabled={Boolean(locked) || busy}
                                className="h-8 px-3 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Approve</span>
                              </button>
                            )}
                          </div>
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
              const statusInfo = classifyMcqValidationStatus(q.validation_status);
              const canApprove = canApproveMcqQuestion(q);
              const locked = activeLocks[q.question_id];
              const busy = approvingId !== null;
              const excerpt =
                q.question_text.length > 180
                  ? `${q.question_text.slice(0, 180)}…`
                  : q.question_text;

              return (
                <article
                  key={q.question_id}
                  className="bg-surface/95 border border-border rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-mono text-xs text-text-muted">#{q.question_id}</span>
                    <StatusLabel status={statusInfo.label} />
                  </div>
                  <p className="text-sm text-text-main whitespace-pre-wrap break-words leading-relaxed">
                    {excerpt || 'Empty question text'}
                  </p>
                  <dl className="grid grid-cols-1 gap-1 text-xs border-t border-border pt-2.5">
                    <div>
                      <dt className="text-text-muted inline">Skill: </dt>
                      <dd className="text-text-main inline break-words">
                        {q.skill_tag || 'Not provided'}
                      </dd>
                    </div>
                    {q.topic && (
                      <div>
                        <dt className="text-text-muted inline">Topic: </dt>
                        <dd className="text-text-main inline break-words">{q.topic}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-text-muted inline">Difficulty: </dt>
                      <dd className="text-text-main inline">
                        {formatMcqDifficultyLabel(q.difficulty_level)}
                      </dd>
                    </div>
                    {q.created_by !== null && (
                      <div>
                        <dt className="text-text-muted inline">Creator ID: </dt>
                        <dd className="text-text-main font-mono inline">#{q.created_by}</dd>
                      </div>
                    )}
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
                      {q.content_issues.length === 1 ? 'issue' : 'issues'}) — approval disabled.
                    </p>
                  )}
                  {locked && <p className="text-xs text-warning">Locked: {locked.message}</p>}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={(e) => openReviewDialog(q, 'details', e.currentTarget)}
                      disabled={Boolean(locked) || busy}
                      className="h-9 px-3 rounded-lg border border-border bg-surface text-xs font-medium text-text-main hover:bg-surface-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Inspect</span>
                    </button>
                    {canApprove && (
                      <button
                        type="button"
                        onClick={(e) => openReviewDialog(q, 'approve', e.currentTarget)}
                        disabled={Boolean(locked) || busy}
                        className="h-9 px-3.5 rounded-lg bg-primary text-primary-fg text-xs font-semibold hover:bg-primary-hover disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Approve</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="text-xs text-text-muted leading-relaxed">
        Question editing, deletion, rejection, unapproval, archival, and bulk actions are disabled because examinations may reference question IDs across databases without foreign-key enforcement. Correct answers are kept out of compact directory rows and search queries; inspect individual questions inside this authorized administrator view to see answer keys. Uncertainty lock metadata is scoped to the current in-memory authenticated session without deriving from JWT contents or persisting drafts, options, or answer keys in browser storage; it survives normal in-app navigation and clears on sign-out, account switch, or a full page reload.
      </p>

      {activeCreate.open && (
        <AdminMcqQuestionForm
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

      {activeReviewDialog && (
        <AdminMcqReviewDialog
          question={activeReviewDialog.question}
          mode={activeReviewDialog.mode}
          submitting={approvingId === activeReviewDialog.question.question_id}
          errorMessage={activeReviewDialog.errorMessage}
          openerRef={reviewOpenerRef}
          fallbackFocusRef={headingRef}
          onClose={closeReviewDialog}
          onSelectApprove={() =>
            setReviewDialog((prev) =>
              prev && prev.sessionKey === sessionKey
                ? { ...prev, mode: 'approve', errorMessage: null }
                : prev
            )
          }
          onConfirmApprove={() => void handleConfirmApprove()}
        />
      )}
    </div>
  );
}

export default LiveQuestionBank;

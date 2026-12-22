import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, RefreshCw } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/authContextValue';

export interface NotificationItem {
  notification_id: number;
  message: string;
  is_read: boolean;
  created_at: string;
}

function parseNotificationsResponse(raw: unknown): {
  unread_count: number;
  notifications: NotificationItem[];
} | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.notifications)) return null;
  const items: NotificationItem[] = [];
  for (const entry of obj.notifications) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const e = entry as Record<string, unknown>;
    if (
      typeof e.notification_id !== 'number' ||
      !Number.isSafeInteger(e.notification_id) ||
      e.notification_id <= 0 ||
      typeof e.message !== 'string'
    ) {
      return null;
    }
    items.push({
      notification_id: e.notification_id,
      message: e.message,
      is_read: e.is_read === true,
      created_at: typeof e.created_at === 'string' ? e.created_at : '',
    });
  }
  const unread =
    typeof obj.unread_count === 'number' && Number.isInteger(obj.unread_count) && obj.unread_count >= 0
      ? obj.unread_count
      : items.filter((n) => !n.is_read).length;
  return { unread_count: unread, notifications: items };
}

/**
 * Lightweight on-demand in-app notification popover reusing existing
 * GET /notifications and PUT /notifications/{id}/read endpoints.
 * No polling loops, no fake notifications, strictly account-isolated.
 */
export function NotificationBell() {
  const { user, token } = useAuth();
  const sessionKey = `${user?.user_id ?? 'anon'}:${token ?? ''}`;
  const isAuthenticated = Boolean(user && token);

  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    unreadCount: number;
    items: NotificationItem[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<number | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const requestIdRef = useRef(0);
  const sessionKeyRef = useRef(sessionKey);

  useEffect(() => {
    sessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  const loadNotifications = useCallback(async (signal?: AbortSignal) => {
    if (!isAuthenticated) return;
    const reqId = (requestIdRef.current += 1);
    const activeKey = sessionKeyRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = await api.get('/notifications', { signal });
      if (signal?.aborted || requestIdRef.current !== reqId || sessionKeyRef.current !== activeKey) {
        return;
      }
      const parsed = parseNotificationsResponse(response.data);
      if (!parsed) {
        setError('Unable to read notifications.');
        return;
      }
      setSnapshot({
        key: activeKey,
        unreadCount: parsed.unread_count,
        items: parsed.notifications,
      });
    } catch {
      if (signal?.aborted || requestIdRef.current !== reqId || sessionKeyRef.current !== activeKey) {
        return;
      }
      setError('Unable to load notifications.');
    } finally {
      if (!signal?.aborted && requestIdRef.current === reqId && sessionKeyRef.current === activeKey) {
        setLoading(false);
      }
    }
  }, [isAuthenticated]);

  // Initial fetch once per authenticated account/token (zero polling)
  useEffect(() => {
    if (!isAuthenticated) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadNotifications(controller.signal);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isAuthenticated, loadNotifications, sessionKey]);

  // Close on Escape or outside click and restore focus cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  if (!isAuthenticated) return null;

  const activeData = snapshot?.key === sessionKey ? snapshot : null;
  const unreadCount = activeData?.unreadCount ?? 0;
  const items = activeData?.items ?? [];

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      void loadNotifications();
    }
  };

  const handleMarkRead = async (notificationId: number) => {
    if (markingId !== null) return;
    const activeKey = sessionKeyRef.current;
    setMarkingId(notificationId);
    setError(null);
    try {
      await api.put(`/notifications/${notificationId}/read`);
      if (sessionKeyRef.current !== activeKey) return;
      setSnapshot((prev) => {
        if (!prev || prev.key !== activeKey) return prev;
        const nextItems = prev.items.map((n) =>
          n.notification_id === notificationId ? { ...n, is_read: true } : n
        );
        return {
          key: activeKey,
          items: nextItems,
          unreadCount: nextItems.filter((n) => !n.is_read).length,
        };
      });
    } catch {
      if (sessionKeyRef.current === activeKey) {
        setError('Unable to mark notification as read.');
      }
    } finally {
      setMarkingId(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        aria-label={
          unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative w-9 h-9 rounded-lg border border-border bg-surface text-text-main flex items-center justify-center hover:bg-surface-hover transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-fg text-[10px] font-bold flex items-center justify-center"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-surface shadow-xl z-40 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
            <h2 className="text-sm font-semibold text-text-main">
              Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </h2>
            <button
              type="button"
              onClick={() => void loadNotifications()}
              disabled={loading}
              aria-label="Refresh notifications"
              className="p-1.5 rounded-md text-text-muted hover:text-text-main hover:bg-surface-hover disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border">
            {error && (
              <p role="alert" className="px-4 py-3 text-xs text-danger">
                {error}
              </p>
            )}
            {!error && loading && items.length === 0 && (
              <p className="px-4 py-6 text-xs text-text-muted text-center">Loading notifications...</p>
            )}
            {!error && !loading && items.length === 0 && (
              <p className="px-4 py-6 text-xs text-text-muted text-center">No notifications yet.</p>
            )}
            {items.map((item) => (
              <div
                key={item.notification_id}
                className={`px-4 py-3 space-y-1.5 text-xs ${item.is_read ? 'bg-surface' : 'bg-primary/5'}`}
              >
                <p className="text-text-main leading-relaxed break-words">{item.message}</p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-text-muted">
                  <span>{item.created_at || 'Recorded'}</span>
                  {!item.is_read && (
                    <button
                      type="button"
                      disabled={markingId === item.notification_id}
                      onClick={() => void handleMarkRead(item.notification_id)}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span>Mark read</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

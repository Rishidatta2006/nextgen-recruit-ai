import { useState, useEffect, useCallback, useRef } from 'react';
import { postEventBatch } from '../services/behaviorService';
import { useContext } from 'react';
import { AuthContext } from '../context/AuthContext';

/**
 * useBehavioralTracker
 * ---------------------
 * Tracks all candidate behaviors during an active exam session and
 * batches events to the backend every 5 seconds.
 *
 * Returns:
 *   warnings      — count of suspicious events (shown to candidate)
 *   logEvent      — manual event logger (e.g. for answer_change)
 *   onCodeChange  — call this from Monaco onChange to detect large inserts
 *   currentScore  — latest cheating score from last batch response (0–100)
 *   riskLevel     — 'safe' | 'suspicious' | 'high_risk'
 *   riskColor     — Tailwind color string matching riskLevel
 */
export const useBehavioralTracker = (examId, isExamActive) => {
  const { user } = useContext(AuthContext);

  const [warnings, setWarnings]         = useState(0);
  const [currentScore, setCurrentScore] = useState(0);
  const [riskLevel, setRiskLevel]       = useState('safe');

  const eventQueue      = useRef([]);
  const batchIntervalRef = useRef(null);
  const lastKeyTime     = useRef(null);
  const idleTimeout     = useRef(null);
  const prevCodeRef     = useRef('');

  const REPORTING_INTERVAL = 5000;   // flush every 5 s
  const IDLE_THRESHOLD     = 30000;  // 30 s of inactivity = idle event

  // ── Risk colour helper ──────────────────────────────────────────────────────
  const riskColor = {
    safe:       'text-green-500',
    suspicious: 'text-yellow-500',
    high_risk:  'text-red-600',
  }[riskLevel] || 'text-green-500';

  // ── Core event logger ───────────────────────────────────────────────────────
  const logEvent = useCallback((eventType, payload = null) => {
    if (!isExamActive) return;
    eventQueue.current.push({
      event_type: eventType,
      payload,
      client_ts: new Date().toISOString(),
    });

    if (['tab_switch', 'window_blur', 'fullscreen_exit', 'paste', 'large_insert'].includes(eventType)) {
      setWarnings(w => w + 1);
      console.warn(`[BehavioralTracker] Suspicious: ${eventType}`);
    }
  }, [isExamActive]);

  // ── Batch flush ─────────────────────────────────────────────────────────────
  const flushEvents = useCallback(async () => {
    if (eventQueue.current.length === 0) return;

    const eventsToSend = eventQueue.current.splice(0, 200);
    try {
      const res = await postEventBatch(
        parseInt(examId, 10),
        user?.id || null,
        eventsToSend,
      );
      if (res?.current_score !== undefined) setCurrentScore(res.current_score);
      if (res?.risk_level)                 setRiskLevel(res.risk_level);
    } catch (err) {
      console.error('[BehavioralTracker] Batch send failed — re-queuing:', err);
      // Put events back at the front of the queue
      eventQueue.current = [...eventsToSend, ...eventQueue.current];
    }
  }, [examId, user]);

  // ── Keystroke handler ───────────────────────────────────────────────────────
  const handleKeyDown = useCallback((e) => {
    if (!isExamActive) return;

    // Reset idle timer
    clearTimeout(idleTimeout.current);
    idleTimeout.current = setTimeout(() => {
      logEvent('idle_detected', { idle_duration: IDLE_THRESHOLD / 1000 });
    }, IDLE_THRESHOLD);

    const now = Date.now();
    if (lastKeyTime.current) {
      const interval_ms = now - lastKeyTime.current;
      const wpm_sample  = (60000 / interval_ms) / 5;
      logEvent('keystroke', {
        interval_ms,
        wpm_sample,
        key: e.key.length === 1 ? 'char' : e.key,
      });
    }
    lastKeyTime.current = now;
  }, [isExamActive, logEvent]);

  // ── Paste handler (DOM) ─────────────────────────────────────────────────────
  const handlePaste = useCallback((e) => {
    if (!isExamActive) return;
    const text = e.clipboardData?.getData('text') || '';
    logEvent('paste', { char_count: text.length, is_large: text.length > 80 });
    if (text.length > 80) {
      logEvent('large_insert', { char_count: text.length, source: 'paste' });
    }
  }, [isExamActive, logEvent]);

  // ── Monaco editor change handler (call from onChange) ──────────────────────
  const onCodeChange = useCallback((newValue) => {
    if (!isExamActive) return;
    const prev = prevCodeRef.current;
    const delta = (newValue?.length || 0) - (prev?.length || 0);

    // Detect large instant insertions that DOM paste event might miss in Monaco
    if (delta > 80) {
      logEvent('large_insert', { char_count: delta, source: 'editor_delta' });
    }
    prevCodeRef.current = newValue || '';
  }, [isExamActive, logEvent]);

  // ── Window / visibility events ──────────────────────────────────────────────
  useEffect(() => {
    if (!isExamActive) {
      clearInterval(batchIntervalRef.current);
      clearTimeout(idleTimeout.current);
      return;
    }

    const onVisibility = () => { if (document.hidden) logEvent('tab_switch'); };
    const onBlur       = () => logEvent('window_blur');
    const onFullscreen = () => { if (!document.fullscreenElement) logEvent('fullscreen_exit'); };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur',             onBlur);
    document.addEventListener('fullscreenchange', onFullscreen);
    window.addEventListener('keydown',          handleKeyDown);
    window.addEventListener('paste',            handlePaste);

    // Initial idle timer
    idleTimeout.current = setTimeout(() => {
      logEvent('idle_detected', { idle_duration: IDLE_THRESHOLD / 1000 });
    }, IDLE_THRESHOLD);

    batchIntervalRef.current = setInterval(flushEvents, REPORTING_INTERVAL);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur',             onBlur);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('keydown',          handleKeyDown);
      window.removeEventListener('paste',            handlePaste);
      clearInterval(batchIntervalRef.current);
      clearTimeout(idleTimeout.current);
      // Final flush on unmount
      if (eventQueue.current.length > 0) flushEvents();
    };
  }, [isExamActive, logEvent, flushEvents, handleKeyDown, handlePaste]);

  return { warnings, logEvent, onCodeChange, currentScore, riskLevel, riskColor };
};

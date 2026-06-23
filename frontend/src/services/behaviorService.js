/**
 * services/behaviorService.js
 * ----------------------------
 * Centralized behavioral tracking API & WebSocket helpers.
 */

import api from './api';

const BASE = '/behavioral';

// ── REST helpers ──────────────────────────────────────────────────────────────

/**
 * Post a batch of behavioral events.
 * @param {number} examId
 * @param {number|null} userId
 * @param {Array}  events
 */
export async function postEventBatch(examId, userId, events) {
  const { data } = await api.post(`${BASE}/events`, {
    exam_id: examId,
    user_id: userId,
    events,
  });
  return data; // { success, events_stored, current_score, risk_level, alert_triggered }
}

/**
 * Trigger explicit metric recompute for an exam (recruiter action).
 * @param {number} examId
 * @param {number|null} userId
 */
export async function processMetrics(examId, userId = null) {
  const { data } = await api.post(`${BASE}/process`, { exam_id: examId, user_id: userId });
  return data; // { exam_id, cheating_score, risk_level, flags, recomputed_at }
}

/**
 * Get lightweight score for an exam.
 * @param {number} examId
 */
export async function getScore(examId) {
  const { data } = await api.get(`${BASE}/score/${examId}`);
  return data;
}

/**
 * Get score scoped to a specific user + exam.
 * @param {number} userId
 * @param {number} examId
 */
export async function getScoreByUser(userId, examId) {
  const { data } = await api.get(`${BASE}/score/${userId}/${examId}`);
  return data;
}

/**
 * Get full metrics breakdown for an exam.
 * @param {number} examId
 */
export async function getMetrics(examId) {
  const { data } = await api.get(`${BASE}/metrics/${examId}`);
  return data;
}

// ── WebSocket helper ──────────────────────────────────────────────────────────

/**
 * Open a WebSocket connection to receive real-time behavioral alerts.
 *
 * @param {number}   examId
 * @param {function} onMessage  — called with parsed JSON message object
 * @param {function} onError    — called on connection error
 * @returns {WebSocket}
 */
export function connectBehaviorWS(examId, onMessage, onError) {
  const wsBase = import.meta.env.VITE_WS_URL || 'ws://127.0.0.1:8000';
  const ws = new WebSocket(`${wsBase}/behavioral/ws/${examId}`);

  ws.onopen = () => {
    console.info(`[BehaviorWS] Connected to exam_id=${examId}`);
  };

  ws.onmessage = (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      onMessage(msg);
    } catch {
      console.warn('[BehaviorWS] Non-JSON message received:', evt.data);
    }
  };

  ws.onerror = (err) => {
    console.error('[BehaviorWS] Error:', err);
    if (onError) onError(err);
  };

  ws.onclose = () => {
    console.info(`[BehaviorWS] Disconnected from exam_id=${examId}`);
  };

  return ws;
}

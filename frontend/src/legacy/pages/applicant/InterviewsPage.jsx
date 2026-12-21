/**
 * InterviewsPage.jsx  (Applicant)
 * ---------------------------------
 * AI-first interview hub. Shows:
 *  1. Eligible applications to START a new AI interview
 *  2. Past completed AI interview sessions with scores & risk level
 *
 * Jitsi-based "Scheduled Video Interviews" section has been removed.
 * Everything now runs through the AI interview engine.
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import {
  BrainCircuit, ChevronRight, Zap, CheckCircle2,
  Mic, BarChart2, Clock, AlertTriangle, ShieldCheck,
  ShieldAlert, Shield, RefreshCw, Trophy
} from 'lucide-react';

// ── Helpers ───────────────────────────────────────────────────────────────────

const riskConfig = {
  LOW: { label: 'Low Risk', color: '#34d399', bg: 'rgba(52,211,153,0.12)', border: 'rgba(52,211,153,0.3)', icon: <ShieldCheck size={13} /> },
  MEDIUM: { label: 'Medium Risk', color: '#fbbf24', bg: 'rgba(251,191,36,0.12)', border: 'rgba(251,191,36,0.3)', icon: <Shield size={13} /> },
  HIGH: { label: 'High Risk', color: '#f87171', bg: 'rgba(248,113,113,0.12)', border: 'rgba(248,113,113,0.3)', icon: <ShieldAlert size={13} /> },
};

const scoreColor = (s) => {
  if (s >= 75) return '#34d399';
  if (s >= 50) return '#fbbf24';
  return '#f87171';
};

const statusBadge = (status) => ({
  in_progress: { label: 'In Progress', color: '#818cf8', bg: 'rgba(129,140,248,0.15)' },
  completed: { label: 'Completed', color: '#34d399', bg: 'rgba(52,211,153,0.15)' },
  abandoned: { label: 'Abandoned', color: '#64748b', bg: 'rgba(100,116,139,0.15)' },
}[status] || { label: status, color: '#94a3b8', bg: 'rgba(148,163,184,0.1)' });

const features = [
  { icon: <Mic size={14} />, label: 'Voice Recognition via Whisper' },
  { icon: <BrainCircuit size={14} />, label: 'Adaptive AI Questions' },
  { icon: <BarChart2 size={14} />, label: 'Real-time Evaluation' },
  { icon: <Trophy size={14} />, label: 'Full Trust Assessment' },
];

// ── Main Component ─────────────────────────────────────────────────────────────

export default function InterviewsPage() {
  const [applications, setApplications] = useState([]);
  const [pastSessions, setPastSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const navigate = useNavigate();

  const fetchData = async () => {
    try {
      // Applications eligible for AI interview
      const appRes = await api.get('/applicant/applications').catch(() => ({ data: { data: [] } }));
      const apps = appRes.data.data || [];
      const eligible = apps.filter(app =>
        ['shortlisted', 'interview', 'exam_passed', 'interview_scheduled'].includes(app.status?.toLowerCase()) ||
        app.recruiter_decision === 'interview'
      );
      setApplications(eligible);

      // Past AI interview sessions
      const sessRes = await api.get('/ai-interview/my-sessions').catch(() => ({ data: { sessions: [] } }));
      setPastSessions(sessRes.data.sessions || []);

    } catch (err) {
      console.error('[INTERVIEWS] Fetch error:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const handleRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  if (loading) return (
    <div style={s.loadingWrap}>
      <div style={s.spinner} />
      <p style={{ color: '#94a3b8', fontSize: 14, margin: 0 }}>Loading your interviews...</p>
    </div>
  );

  return (
    <div style={s.page}>

      {/* ── Page Header ─────────────────────────────────────────────────────── */}
      <div style={s.pageHeader}>
        <div>
          <h1 style={s.pageTitle}>AI Interview Hub</h1>
          <p style={s.pageSubtitle}>
            Your AI-powered interview experience — speak your answers, get evaluated in real time.
          </p>
        </div>
        <button onClick={handleRefresh} style={s.refreshBtn} disabled={refreshing}>
          <RefreshCw size={15} style={{ animation: refreshing ? 'spin 1s linear infinite' : 'none' }} />
          Refresh
        </button>
      </div>

      {/* ── Start New Interview ──────────────────────────────────────────────── */}
      <div style={s.heroCard}>
        {/* Header */}
        <div style={s.heroHeader}>
          <div style={s.heroLeft}>
            <div style={s.heroIconBox}>
              <BrainCircuit size={26} color="#818cf8" />
            </div>
            <div>
              <h2 style={s.heroTitle}>Start Your AI Interview</h2>
              <p style={s.heroSub}>
                An adaptive AI asks tailored questions, analyzes your voice responses, and generates a trust-based evaluation report.
              </p>
            </div>
          </div>
          <div style={s.poweredBadge}>
            <Zap size={11} color="#fbbf24" />
            Powered by Ollama + Whisper
          </div>
        </div>

        {/* Feature chips */}
        <div style={s.featureRow}>
          {features.map(f => (
            <span key={f.label} style={s.featureChip}>
              {f.icon} {f.label}
            </span>
          ))}
        </div>

        {/* Application list */}
        {applications.length === 0 ? (
          <div style={s.emptyBox}>
            <BrainCircuit size={32} color="#334155" />
            <p style={{ color: '#475569', fontSize: 14, margin: '12px 0 4px', fontWeight: 600 }}>
              No eligible applications yet
            </p>
            <p style={{ color: '#64748b', fontSize: 13, margin: 0 }}>
              AI Interview becomes available once your application reaches the shortlisted or interview stage.
            </p>
          </div>
        ) : (
          <div style={s.appList}>
            <p style={s.appListLabel}>Select an application to begin:</p>
            {applications.map(app => {
              const hasPastSession = pastSessions.some(
                s => String(s.application_id) === String(app.application_id) && s.status === 'completed'
              );
              return (
                <div key={app.application_id} style={s.appRow}>
                  <div style={s.appRowLeft}>
                    <div style={s.appJobDot} />
                    <div>
                      <p style={s.appJobTitle}>{app.job_title || 'Job'}</p>
                      <p style={s.appCompany}>{app.company_name || ''}</p>
                    </div>
                  </div>
                  <div style={s.appRowRight}>
                    {hasPastSession && (
                      <span style={s.retakeBadge}>
                        <CheckCircle2 size={11} color="#34d399" /> Completed · Retake
                      </span>
                    )}
                    <span style={{
                      ...s.statusPill,
                      background: app.status === 'interview' ? 'rgba(52,211,153,0.15)' : 'rgba(129,140,248,0.15)',
                      color: app.status === 'interview' ? '#34d399' : '#818cf8',
                      border: `1px solid ${app.status === 'interview' ? 'rgba(52,211,153,0.3)' : 'rgba(129,140,248,0.3)'}`,
                    }}>
                      {app.status || 'Shortlisted'}
                    </span>
                    <button
                      id={`ai-interview-btn-${app.application_id}`}
                      onClick={() => navigate(`/applicant/ai-interview/${app.application_id}`)}
                      style={s.startBtn}
                    >
                      <BrainCircuit size={14} />
                      {hasPastSession ? 'Retake Interview' : 'Start Interview'}
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Past Sessions ────────────────────────────────────────────────────── */}
      {pastSessions.length > 0 && (
        <div style={s.section}>
          <h2 style={s.sectionTitle}>
            <BarChart2 size={18} color="#818cf8" /> Past Interview Sessions
          </h2>
          <div style={s.sessionList}>
            {pastSessions.map(sess => {
              const risk = riskConfig[sess.risk_level] || riskConfig.MEDIUM;
              const st = statusBadge(sess.status);
              const score = sess.performance_score ?? sess.overall_score ?? 0;
              return (
                <div key={sess.session_id} style={s.sessionCard}>
                  {/* Left: job + date */}
                  <div style={s.sessLeft}>
                    <p style={s.sessJob}>{sess.job_title || 'Interview'}</p>
                    <div style={s.sessMeta}>
                      <Clock size={11} color="#64748b" />
                      <span style={{ color: '#64748b', fontSize: 11 }}>
                        {new Date(sess.created_at).toLocaleDateString('en-US', {
                          year: 'numeric', month: 'short', day: 'numeric'
                        })}
                      </span>
                      <span style={{ ...s.statusMini, color: st.color, background: st.bg }}>
                        {st.label}
                      </span>
                    </div>
                  </div>

                  {/* Center: scores */}
                  {sess.status === 'completed' && (
                    <div style={s.sessScores}>
                      <div style={s.scoreBox}>
                        <span style={{ ...s.scoreNum, color: scoreColor(score) }}>
                          {Math.round(score)}
                        </span>
                        <span style={s.scoreLabel}>Performance</span>
                      </div>
                      {sess.suspicious_percentage != null && (
                        <div style={s.scoreBox}>
                          <span style={{ ...s.scoreNum, color: scoreColor(100 - sess.suspicious_percentage) }}>
                            {Math.round(sess.suspicious_percentage)}%
                          </span>
                          <span style={s.scoreLabel}>Suspicion</span>
                        </div>
                      )}
                      {sess.risk_level && (
                        <div style={{
                          ...s.riskBadge,
                          color: risk.color,
                          background: risk.bg,
                          border: `1px solid ${risk.border}`,
                        }}>
                          {risk.icon} {risk.label}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Right: questions count */}
                  <div style={s.sessRight}>
                    <span style={s.qCount}>
                      {sess.total_questions}/{sess.max_questions} Q&As
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const s = {
  page: {
    maxWidth: 900,
    margin: '0 auto',
    padding: '8px 0 40px',
    display: 'flex',
    flexDirection: 'column',
    gap: 28,
    fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
  },
  pageHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  pageTitle: {
    fontSize: 24,
    fontWeight: 800,
    color: '#ffffffff',
    margin: '0 0 4px',
  },
  pageSubtitle: {
    fontSize: 13,
    color: '#64748b',
    margin: 0,
  },
  refreshBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '8px 14px',
    background: 'rgba(99,102,241,0.06)',
    border: '1px solid rgba(99,102,241,0.2)',
    borderRadius: 8,
    color: '#6366f1',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    flexShrink: 0,
  },
  loadingWrap: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 12,
    padding: '80px 24px',
  },
  spinner: {
    width: 28,
    height: 28,
    border: '3px solid rgba(99,102,241,0.2)',
    borderTop: '3px solid #6366f1',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },

  // ── Hero card ───────────────────────────────────────────────────────────────
  heroCard: {
    background: 'linear-gradient(135deg, #0f0c29 0%, #1e1b4b 60%, #1a1a3e 100%)',
    borderRadius: 20,
    border: '1px solid rgba(99,102,241,0.28)',
    padding: 28,
    boxShadow: '0 8px 32px rgba(99,102,241,0.18)',
  },
  heroHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
    marginBottom: 20,
    flexWrap: 'wrap',
  },
  heroLeft: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 16,
  },
  heroIconBox: {
    width: 52,
    height: 52,
    borderRadius: 14,
    background: 'rgba(99,102,241,0.2)',
    border: '1px solid rgba(99,102,241,0.3)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: 700,
    color: '#e2e8f0',
    margin: '0 0 5px',
  },
  heroSub: {
    fontSize: 13,
    color: '#94a3b8',
    margin: 0,
    maxWidth: 480,
    lineHeight: 1.55,
  },
  poweredBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    fontSize: 11,
    color: '#fbbf24',
    background: 'rgba(251,191,36,0.1)',
    border: '1px solid rgba(251,191,36,0.2)',
    padding: '4px 10px',
    borderRadius: 20,
    whiteSpace: 'nowrap',
    flexShrink: 0,
  },
  featureRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 24,
  },
  featureChip: {
    display: 'flex',
    alignItems: 'center',
    gap: 5,
    fontSize: 11,
    color: '#a5b4fc',
    background: 'rgba(99,102,241,0.12)',
    border: '1px solid rgba(99,102,241,0.2)',
    padding: '4px 10px',
    borderRadius: 20,
  },

  emptyBox: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '32px 20px',
    background: 'rgba(255,255,255,0.03)',
    borderRadius: 12,
    border: '1px solid rgba(255,255,255,0.06)',
    textAlign: 'center',
  },
  appList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  appListLabel: {
    fontSize: 11,
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    margin: '0 0 6px',
  },
  appRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: '14px 18px',
    background: 'rgba(255,255,255,0.04)',
    borderRadius: 12,
    border: '1px solid rgba(255,255,255,0.07)',
    flexWrap: 'wrap',
    transition: 'background 0.2s',
  },
  appRowLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
  },
  appJobDot: {
    width: 8,
    height: 8,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
    flexShrink: 0,
  },
  appJobTitle: {
    fontSize: 14,
    fontWeight: 600,
    color: '#e2e8f0',
    margin: '0 0 2px',
  },
  appCompany: {
    fontSize: 12,
    color: '#64748b',
    margin: 0,
  },
  appRowRight: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  retakeBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    color: '#34d399',
    background: 'rgba(52,211,153,0.1)',
    border: '1px solid rgba(52,211,153,0.2)',
    padding: '3px 8px',
    borderRadius: 20,
  },
  statusPill: {
    fontSize: 11,
    fontWeight: 600,
    padding: '3px 10px',
    borderRadius: 20,
    textTransform: 'capitalize',
  },
  startBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    padding: '9px 18px',
    background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
    border: 'none',
    borderRadius: 10,
    color: '#fff',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    boxShadow: '0 3px 12px rgba(99,102,241,0.35)',
    transition: 'opacity 0.2s',
  },

  // ── Past sessions ──────────────────────────────────────────────────────────
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 14,
  },
  sectionTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 16,
    fontWeight: 700,
    color: '#1e293b',
    margin: 0,
  },
  sessionList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  sessionCard: {
    display: 'flex',
    alignItems: 'center',
    gap: 20,
    padding: '16px 20px',
    background: '#fff',
    borderRadius: 14,
    border: '1px solid #e2e8f0',
    boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
    flexWrap: 'wrap',
  },
  sessLeft: {
    flex: 1,
    minWidth: 160,
  },
  sessJob: {
    fontSize: 14,
    fontWeight: 700,
    color: '#1e293b',
    margin: '0 0 5px',
  },
  sessMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
  },
  statusMini: {
    fontSize: 10,
    fontWeight: 600,
    padding: '2px 7px',
    borderRadius: 20,
    textTransform: 'capitalize',
  },
  sessScores: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    flexWrap: 'wrap',
  },
  scoreBox: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 2,
  },
  scoreNum: {
    fontSize: 20,
    fontWeight: 800,
    lineHeight: 1,
  },
  scoreLabel: {
    fontSize: 10,
    color: '#94a3b8',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  riskBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    fontWeight: 700,
    padding: '4px 10px',
    borderRadius: 20,
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  },
  sessRight: {
    display: 'flex',
    alignItems: 'center',
  },
  qCount: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: 500,
    background: '#f8fafc',
    border: '1px solid #e2e8f0',
    padding: '4px 10px',
    borderRadius: 8,
  },
};

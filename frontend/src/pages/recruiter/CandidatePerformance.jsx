/**
 * CandidatePerformance.jsx — v4.0 (Decision Engine)
 * ---------------------------------------------------
 * Recruiter dashboard with full Decision Engine explainability.
 *
 * New in v4.0:
 *   - Score breakdown panel (6 weighted category bars)
 *   - Risk triggers list (deterministic rule results)
 *   - Recommendation reason (AI-generated detailed rationale)
 *   - Major risk factors section
 *   - "Re-run Decision Engine" button for legacy sessions
 *   - DE badge on cards to indicate engine version
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  BrainCircuit, Search, SortDesc, Filter, ChevronDown, ChevronUp,
  RefreshCw, ShieldCheck, Shield, ShieldAlert, Briefcase, Star,
  CheckCircle, XCircle, TrendingUp, MessageSquare, Activity,
  Zap, Eye, BarChart2, AlertTriangle, Users, Clock, Target,
  Cpu, RotateCcw, Info, TrendingDown, Award, FileText, Lightbulb,
} from 'lucide-react';
import { getRecruiterSessions, makeRecruiterDecision, rerunDecisionEngine } from '../../services/aiInterviewService';
import api from '../../services/api';

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────────────────────

const RISK_CFG = {
  LOW:    { label: 'Low Risk',    color: '#34d399', bgColor: 'rgba(52,211,153,0.1)',  borderColor: 'rgba(52,211,153,0.25)', Icon: ShieldCheck },
  MEDIUM: { label: 'Medium Risk', color: '#fbbf24', bgColor: 'rgba(251,191,36,0.1)',  borderColor: 'rgba(251,191,36,0.25)',  Icon: Shield },
  HIGH:   { label: 'High Risk',   color: '#f87171', bgColor: 'rgba(248,113,113,0.1)', borderColor: 'rgba(248,113,113,0.25)', Icon: ShieldAlert },
};

const SIGNAL_CFG = {
  'Strong Hire':           { color: '#34d399', bg: 'rgba(52,211,153,0.12)',  border: 'rgba(52,211,153,0.3)',  emoji: '🟢' },
  'Hire with Review':      { color: '#a3e635', bg: 'rgba(163,230,53,0.1)',   border: 'rgba(163,230,53,0.25)', emoji: '🟡' },
  'Further Review Needed': { color: '#fbbf24', bg: 'rgba(251,191,36,0.1)',   border: 'rgba(251,191,36,0.3)',  emoji: '🔶' },
  'Do Not Hire':           { color: '#f87171', bg: 'rgba(248,113,113,0.1)',  border: 'rgba(248,113,113,0.3)', emoji: '🔴' },
};

const CATEGORY_CFG = {
  technical_performance: { label: 'Technical',    color: '#818cf8', icon: <Cpu size={11} /> },
  reasoning:             { label: 'Reasoning',    color: '#a78bfa', icon: <BrainCircuit size={11} /> },
  communication:         { label: 'Communication',color: '#34d399', icon: <MessageSquare size={11} /> },
  skill_validation:      { label: 'Skill Match',  color: '#fbbf24', icon: <Target size={11} /> },
  consistency:           { label: 'Consistency',  color: '#6ee7b7', icon: <Zap size={11} /> },
  integrity_monitoring:  { label: 'Integrity',    color: '#f87171', icon: <Eye size={11} /> },
};

const scoreColor = s => s >= 75 ? '#34d399' : s >= 50 ? '#fbbf24' : '#f87171';

// ─────────────────────────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────

function ScoreRing({ value, size = 72, label }) {
  const r = size / 2 - 8;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.max(0, Math.min(100, value || 0)) / 100) * circ;
  const color = scoreColor(value || 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={7} />
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={7}
          strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={offset}
          transform={`rotate(-90 ${size/2} ${size/2})`}
          style={{ transition: 'stroke-dashoffset 0.6s ease' }} />
        <text x={size/2} y={size/2+1} textAnchor="middle" dominantBaseline="middle"
          fill={color} fontSize={size < 70 ? 13 : 16} fontWeight="900" fontFamily="monospace">
          {Math.round(value || 0)}
        </text>
      </svg>
      {label && <span style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>}
    </div>
  );
}

function SuspicionBar({ value }) {
  const v = Math.round(value || 0);
  const color = v >= 60 ? '#f87171' : v >= 35 ? '#fbbf24' : '#34d399';
  return (
    <div style={{ width: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#64748b', marginBottom: 4 }}>
        <span style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>Suspicion</span>
        <span style={{ fontWeight: 800, color }}>{v}%</span>
      </div>
      <div style={{ height: 5, background: 'rgba(255,255,255,0.05)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${v}%`, background: color, borderRadius: 3, transition: 'width 0.6s ease' }} />
      </div>
    </div>
  );
}

function CategoryBar({ label, value, color, icon }) {
  const v = Math.round(value || 0);
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, marginBottom: 4 }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#94a3b8' }}>
          <span style={{ color }}>{icon}</span>
          {label}
        </span>
        <span style={{ fontWeight: 700, color: scoreColor(v), fontFamily: 'monospace', fontSize: 12 }}>{v}</span>
      </div>
      <div style={{ height: 5, background: 'rgba(255,255,255,0.05)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{
          height: '100%', width: `${v}%`, borderRadius: 3,
          background: `linear-gradient(90deg, ${color}88, ${color})`,
          transition: 'width 0.6s ease',
        }} />
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, color = '#818cf8', sub }) {
  return (
    <div style={S.statCard}>
      <div style={{ ...S.statIcon, color, background: `${color}18`, border: `1px solid ${color}30` }}>{icon}</div>
      <div>
        <div style={{ fontSize: 24, fontWeight: 900, color, lineHeight: 1 }}>{value}</div>
        <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>{label}</div>
        {sub && <div style={{ fontSize: 10, color: '#475569', marginTop: 2 }}>{sub}</div>}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SCORE BREAKDOWN PANEL
// ─────────────────────────────────────────────────────────────────────────────

function ScoreBreakdownPanel({ breakdown }) {
  if (!breakdown || Object.keys(breakdown).length === 0) return null;
  return (
    <div style={S.detailSection}>
      <p style={S.detailTitle}><BarChart2 size={12} color="#818cf8" /> Score Breakdown <span style={{ fontSize: 9, color: '#475569', fontWeight: 400, textTransform: 'none', marginLeft: 4 }}>Decision Engine v4.0</span></p>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 20px' }}>
        {Object.entries(CATEGORY_CFG).map(([key, cfg]) => (
          breakdown[key] !== undefined && (
            <CategoryBar
              key={key}
              label={cfg.label}
              value={breakdown[key]}
              color={cfg.color}
              icon={cfg.icon}
            />
          )
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RISK TRIGGERS PANEL
// ─────────────────────────────────────────────────────────────────────────────

function RiskTriggersPanel({ triggers, risk }) {
  if (!triggers || triggers.length === 0) return null;
  const riskCfg = RISK_CFG[risk] || RISK_CFG.MEDIUM;
  return (
    <div style={{ ...S.detailSection, borderColor: `${riskCfg.color}30`, background: `${riskCfg.color}06` }}>
      <p style={{ ...S.detailTitle, color: riskCfg.color }}>
        <riskCfg.Icon size={12} color={riskCfg.color} /> Risk Trigger Analysis ({triggers.length})
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {triggers.map((t, i) => (
          <div key={i} style={{
            display: 'flex', alignItems: 'flex-start', gap: 8,
            fontSize: 12, color: '#94a3b8', lineHeight: 1.5,
          }}>
            <span style={{ color: riskCfg.color, flexShrink: 0, marginTop: 1 }}>⚠</span>
            <span>{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RECOMMENDATION REASON PANEL
// ─────────────────────────────────────────────────────────────────────────────

function RecommendationPanel({ reason, signal }) {
  if (!reason) return null;
  const cfg = SIGNAL_CFG[signal] || SIGNAL_CFG['Further Review Needed'];
  return (
    <div style={{ ...S.detailSection, borderColor: cfg.border, background: cfg.bg }}>
      <p style={{ ...S.detailTitle, color: cfg.color }}>
        <Award size={12} color={cfg.color} /> Hiring Recommendation Rationale
      </p>
      <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.75, margin: 0, fontStyle: 'italic' }}>
        {reason}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// REJECTION FEEDBACK PANEL (Recruiter view of candidate's rejection explanation)
// ─────────────────────────────────────────────────────────────────────────────

function RejectionFeedbackPanel({ applicationId, hiringSignal }) {
  const [data, setData] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [fetched, setFetched] = React.useState(false);

  // Only relevant for rejected candidates
  if (hiringSignal !== 'Do Not Hire') return null;

  const fetchFeedback = async () => {
    if (fetched || !applicationId) return;
    setLoading(true);
    try {
      const res = await api.get(`/applicant/application/${applicationId}/rejection-feedback`);
      setData(res.data.data?.rejection_explanation || null);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
      setFetched(true);
    }
  };

  React.useEffect(() => { fetchFeedback(); }, [applicationId]);

  if (loading) return (
    <div style={{ ...S.detailSection, display: 'flex', alignItems: 'center', gap: 12 }}>
      <div style={S.spinner} />
      <span style={{ fontSize: 12, color: '#64748b' }}>Loading rejection analysis…</span>
    </div>
  );

  if (!data) return null;

  return (
    <div style={{ ...S.detailSection, borderColor: 'rgba(248,113,113,0.2)', background: 'rgba(248,113,113,0.03)' }}>
      <p style={{ ...S.detailTitle, color: '#f87171' }}>
        <FileText size={12} color="#f87171" /> Candidate Rejection Feedback
        <span style={{ fontSize: 9, color: '#475569', fontWeight: 400, textTransform: 'none', marginLeft: 6 }}>
          AI-generated for candidate
        </span>
      </p>

      {/* Main reason */}
      <div style={{
        background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.15)',
        borderRadius: 10, padding: '12px 14px', marginBottom: 14,
      }}>
        <p style={{ fontSize: 11, color: '#fca5a5', fontWeight: 600, margin: '0 0 4px' }}>Summary</p>
        <p style={{ fontSize: 12, color: '#fecaca', lineHeight: 1.6, margin: 0 }}>{data.main_reason}</p>
      </div>

      {/* Missing skills */}
      {data.missing_skills?.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <p style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Missing Skills</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {data.missing_skills.map((s, i) => (
              <span key={i} style={{
                fontSize: 11, padding: '4px 10px', borderRadius: 20, fontWeight: 600,
                color: '#fca5a5', background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.25)',
              }}>{s}</span>
            ))}
          </div>
        </div>
      )}

      {/* Top improvement suggestions */}
      {data.improvement_suggestions?.length > 0 && (
        <div>
          <p style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            <Lightbulb size={10} style={{ marginRight: 4 }} />Improvement Suggestions
          </p>
          {data.improvement_suggestions.slice(0, 3).map((s, i) => (
            <p key={i} style={{ ...S.bulletItem, color: '#94a3b8' }}>• {s}</p>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CANDIDATE CARD
// ─────────────────────────────────────────────────────────────────────────────

function CandidateCard({ session, onDecision, onRerunDecision }) {
  const [expanded,      setExpanded]      = useState(false);
  const [deciding,      setDeciding]      = useState(false);
  const [rerunning,     setRerunning]     = useState(false);
  const [localDecision, setLocalDecision] = useState(session.recruiter_decision);
  const [sessionData,   setSessionData]   = useState(session);

  const risk   = RISK_CFG[sessionData.risk_level] || RISK_CFG.MEDIUM;
  const signal = SIGNAL_CFG[sessionData.hiring_signal] || SIGNAL_CFG['Further Review Needed'];
  const skill  = sessionData.skill_assessment || {};
  const breakdown       = sessionData.score_breakdown || {};
  const riskTriggers    = sessionData.risk_triggers || [];
  const recReason       = sessionData.recommendation_reason || '';
  const majorRiskFacts  = sessionData.major_risk_factors || [];
  const hasDE           = sessionData.has_decision_engine;

  const handleDecision = async (decision) => {
    setDeciding(true);
    try {
      await onDecision(sessionData.session_id, decision);
      setLocalDecision(decision);
    } catch (e) {
      console.error('Decision failed:', e);
    }
    setDeciding(false);
  };

  const handleRerun = async () => {
    setRerunning(true);
    try {
      const updated = await onRerunDecision(sessionData.session_id);
      if (updated?.result) {
        setSessionData(prev => ({
          ...prev,
          performance_score:      updated.result.performance_score,
          trust_score:            updated.result.trust_score,
          suspicious_percentage:  updated.result.suspicious_percentage,
          risk_level:             updated.result.risk_level,
          hiring_signal:          updated.result.hiring_signal,
          score_breakdown:        updated.result.score_breakdown,
          risk_triggers:          updated.result.risk_triggers,
          decision_summary:       updated.result.decision_summary,
          recommendation_reason:  updated.result.recommendation_reason,
          strengths:              updated.result.strengths,
          areas_for_improvement:  updated.result.weaknesses,
          major_risk_factors:     updated.result.major_risk_factors,
          has_decision_engine:    true,
          ai_summary:             updated.result.decision_summary,
        }));
      }
    } catch (e) {
      console.error('Re-run failed:', e);
    }
    setRerunning(false);
  };

  return (
    <div className="hover-3d" style={{
      ...S.card,
      borderColor: localDecision === 'selected' ? 'rgba(52,211,153,0.3)'
        : localDecision === 'rejected' ? 'rgba(248,113,113,0.15)'
        : 'rgba(255,255,255,0.07)',
    }}>
      {/* ── Card top row ─────────────────────────────────────────── */}
      <div style={S.cardHeader}>

        {/* Avatar */}
        <div style={S.avatarCircle}>
          {(sessionData.candidate_name || '?')[0].toUpperCase()}
        </div>

        {/* Name / role / meta */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 3 }}>
            <span style={S.candidateName}>{sessionData.candidate_name || 'Unknown Candidate'}</span>
            {localDecision && (
              <span style={{
                fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 20, textTransform: 'uppercase',
                color: localDecision === 'selected' ? '#34d399' : '#f87171',
                background: localDecision === 'selected' ? 'rgba(52,211,153,0.1)' : 'rgba(248,113,113,0.1)',
                border: `1px solid ${localDecision === 'selected' ? 'rgba(52,211,153,0.3)' : 'rgba(248,113,113,0.25)'}`,
              }}>
                {localDecision === 'selected' ? '✓ Selected' : '✗ Rejected'}
              </span>
            )}
            {hasDE && (
              <span style={{
                fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 20,
                color: '#818cf8', background: 'rgba(129,140,248,0.1)', border: '1px solid rgba(129,140,248,0.25)',
                letterSpacing: '0.04em',
              }}>DE v4.0</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={S.metaChip}><Briefcase size={10} /> {sessionData.job_title || 'Unknown Role'}</span>
            <span style={S.metaChip}><Clock size={10} /> {new Date(sessionData.created_at).toLocaleDateString()}</span>
            {sessionData.total_warnings > 0 && (
              <span style={{ ...S.metaChip, color: '#fbbf24', borderColor: 'rgba(251,191,36,0.3)' }}>
                <AlertTriangle size={10} /> {sessionData.total_warnings} warning{sessionData.total_warnings > 1 ? 's' : ''}
              </span>
            )}
            {sessionData.status === 'terminated' && (
              <span style={{ ...S.metaChip, color: '#f87171', borderColor: 'rgba(248,113,113,0.3)' }}>Terminated</span>
            )}
          </div>
        </div>

        {/* Score rings */}
        <div style={S.scoresCluster}>
          <ScoreRing value={sessionData.performance_score} label="Perf" size={68} />
          <ScoreRing value={sessionData.trust_score}       label="Trust" size={68} />
        </div>
      </div>

      {/* ── Risk / signal / suspicion row ────────────────────────── */}
      <div style={S.metricsRow}>
        <span style={{ ...S.riskBadge, color: risk.color, background: risk.bgColor, border: `1px solid ${risk.borderColor}` }}>
          <risk.Icon size={11} /> {risk.label}
        </span>
        <span style={{ ...S.signalBadge, color: signal.color, background: signal.bg, border: `1px solid ${signal.border}` }}>
          {signal.emoji} {sessionData.hiring_signal || 'Further Review Needed'}
        </span>
        <span style={{ ...S.metaChip, marginLeft: 'auto' }}>
          {sessionData.total_questions}/{sessionData.max_questions} Qs
        </span>
      </div>

      {/* Suspicion bar */}
      <SuspicionBar value={sessionData.suspicious_percentage} />

      {/* AI summary snippet */}
      {sessionData.ai_summary && (
        <p style={S.summarySnippet}>
          {sessionData.ai_summary.slice(0, 200)}{sessionData.ai_summary.length > 200 ? '…' : ''}
        </p>
      )}

      {/* ── Actions row ─────────────────────────────────────────── */}
      <div style={S.actionsRow}>
        <button onClick={() => setExpanded(e => !e)} style={S.expandBtn}>
          {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          {expanded ? 'Hide Details' : 'View Full Assessment'}
        </button>

        {/* Re-run Decision Engine for legacy sessions */}
        {!hasDE && (
          <button
            onClick={handleRerun}
            disabled={rerunning}
            title="Re-run Decision Engine"
            style={{
              ...S.decisionBtn,
              color: '#818cf8', background: 'rgba(129,140,248,0.08)',
              border: '1px solid rgba(129,140,248,0.25)',
              opacity: rerunning ? 0.6 : 1,
            }}
          >
            <RotateCcw size={13} style={{ animation: rerunning ? 'spin 0.9s linear infinite' : 'none' }} />
            {rerunning ? 'Analyzing…' : 'Run Decision Engine'}
          </button>
        )}

        <div style={{ display: 'flex', gap: 8, marginLeft: hasDE ? 'auto' : 0 }}>
          <button
            onClick={() => handleDecision('selected')}
            disabled={deciding || localDecision === 'selected'}
            style={{
              ...S.decisionBtn,
              color: '#34d399', background: 'rgba(52,211,153,0.08)',
              border: `1px solid ${localDecision === 'selected' ? 'rgba(52,211,153,0.5)' : 'rgba(52,211,153,0.2)'}`,
              opacity: deciding ? 0.6 : 1,
            }}
          >
            <CheckCircle size={13} /> {localDecision === 'selected' ? 'Selected' : 'Select'}
          </button>
          <button
            onClick={() => handleDecision('rejected')}
            disabled={deciding || localDecision === 'rejected'}
            style={{
              ...S.decisionBtn,
              color: '#f87171', background: 'rgba(248,113,113,0.08)',
              border: `1px solid ${localDecision === 'rejected' ? 'rgba(248,113,113,0.5)' : 'rgba(248,113,113,0.2)'}`,
              opacity: deciding ? 0.6 : 1,
            }}
          >
            <XCircle size={13} /> {localDecision === 'rejected' ? 'Rejected' : 'Reject'}
          </button>
        </div>
      </div>

      {/* ── EXPANDED DETAIL ───────────────────────────────────────── */}
      {expanded && (
        <div style={S.expandedPanel}>

          {/* 1. Score Breakdown (Decision Engine) */}
          <ScoreBreakdownPanel breakdown={breakdown} />

          {/* 2. Recommendation Reason */}
          <RecommendationPanel reason={recReason} signal={sessionData.hiring_signal} />

          {/* 3. Strengths / Weaknesses */}
          {(sessionData.strengths?.length > 0 || sessionData.areas_for_improvement?.length > 0) && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {sessionData.strengths?.length > 0 && (
                <div style={S.detailSection}>
                  <p style={{ ...S.detailTitle, color: '#34d399' }}><CheckCircle size={12} color="#34d399" /> Strengths</p>
                  {sessionData.strengths.map((s, i) => (
                    <p key={i} style={S.bulletItem}>• {s}</p>
                  ))}
                </div>
              )}
              {sessionData.areas_for_improvement?.length > 0 && (
                <div style={S.detailSection}>
                  <p style={{ ...S.detailTitle, color: '#fbbf24' }}><TrendingUp size={12} color="#fbbf24" /> To Improve</p>
                  {sessionData.areas_for_improvement.map((s, i) => (
                    <p key={i} style={S.bulletItem}>• {s}</p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 4. Risk Triggers */}
          <RiskTriggersPanel triggers={riskTriggers} risk={sessionData.risk_level} />

          {/* 5. Major Risk Factors (if any) */}
          {majorRiskFacts.length > 0 && (
            <div style={{ ...S.detailSection, borderColor: 'rgba(248,113,113,0.2)', background: 'rgba(248,113,113,0.04)' }}>
              <p style={{ ...S.detailTitle, color: '#f87171' }}>
                <ShieldAlert size={12} color="#f87171" /> Major Risk Factors
              </p>
              {majorRiskFacts.map((item, i) => (
                <p key={i} style={{ ...S.bulletItem, color: '#fca5a5' }}>🚨 {item}</p>
              ))}
            </div>
          )}

          {/* 6. Skill Assessment Bars */}
          {Object.keys(skill).length > 0 && (
            <div style={S.detailSection}>
              <p style={S.detailTitle}><BarChart2 size={12} color="#818cf8" /> Skill Assessment</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {Object.entries(skill).map(([key, val]) => (
                  <div key={key}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
                      <span style={{ color: '#94a3b8', textTransform: 'capitalize' }}>{key.replace(/_/g, ' ')}</span>
                      <span style={{ color: scoreColor(val), fontWeight: 700 }}>{Math.round(val)}</span>
                    </div>
                    <div style={{ height: 4, background: 'rgba(255,255,255,0.06)', borderRadius: 2 }}>
                      <div style={{ height: '100%', width: `${Math.round(val)}%`, background: scoreColor(val), borderRadius: 2 }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 7. Narrative Sections (Ollama) */}
          {[
            { key: 'skill_validation',            label: 'Skill Validation',   icon: <Target size={12} color="#818cf8" /> },
            { key: 'communication_assessment',    label: 'Communication',      icon: <MessageSquare size={12} color="#a5b4fc" /> },
            { key: 'technical_assessment',        label: 'Technical Depth',    icon: <Activity size={12} color="#34d399" /> },
            { key: 'reasoning_assessment',        label: 'Reasoning Ability',  icon: <BrainCircuit size={12} color="#fbbf24" /> },
            { key: 'consistency_analysis',        label: 'Answer Consistency', icon: <Zap size={12} color="#6ee7b7" /> },
            { key: 'suspicious_behavior_summary', label: 'Behavioral Summary', icon: <Eye size={12} color="#f87171" /> },
          ].map(({ key, label, icon }) => sessionData[key] ? (
            <div key={key} style={S.detailSection}>
              <p style={S.detailTitle}>{icon} {label}</p>
              <p style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.7, margin: 0 }}>{sessionData[key]}</p>
            </div>
          ) : null)}

          {/* 8. Inconsistencies */}
          {sessionData.inconsistencies_detected?.length > 0 && (
            <div style={{ ...S.detailSection, borderColor: 'rgba(248,113,113,0.2)', background: 'rgba(248,113,113,0.04)' }}>
              <p style={{ ...S.detailTitle, color: '#f87171' }}><AlertTriangle size={12} color="#f87171" /> Inconsistencies</p>
              {sessionData.inconsistencies_detected.map((item, i) => (
                <p key={i} style={{ ...S.bulletItem, color: '#fca5a5' }}>⚠ {item}</p>
              ))}
            </div>
          )}

          {/* 9. Rejection Feedback (for rejected candidates) */}
          <RejectionFeedbackPanel
            applicationId={sessionData.application_id}
            hiringSignal={sessionData.hiring_signal}
          />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────

const CandidatePerformance = () => {
  const [sessions,   setSessions]   = useState([]);
  const [stats,      setStats]      = useState({});
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState('');
  const [search,     setSearch]     = useState('');
  const [sortBy,     setSortBy]     = useState('performance_score');
  const [sortOrder,  setSortOrder]  = useState('desc');
  const [riskFilter, setRiskFilter] = useState('');

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getRecruiterSessions({
        sortBy, sortOrder,
        riskFilter: riskFilter || undefined,
        search: search || undefined,
      });
      setSessions(data.sessions || []);
      setStats(data.stats || {});
    } catch (e) {
      setError(e?.response?.data?.detail || 'Failed to load candidate sessions.');
    }
    setLoading(false);
  }, [sortBy, sortOrder, riskFilter, search]);

  useEffect(() => { loadSessions(); }, [loadSessions]);

  const handleDecision = useCallback(async (sessionId, decision) => {
    await makeRecruiterDecision(sessionId, decision);
    setSessions(prev => prev.map(s =>
      s.session_id === sessionId ? { ...s, recruiter_decision: decision } : s
    ));
  }, []);

  const handleRerunDecision = useCallback(async (sessionId) => {
    const data = await rerunDecisionEngine(sessionId);
    // Merge updated DE result back into sessions list
    if (data?.result) {
      setSessions(prev => prev.map(s =>
        s.session_id === sessionId
          ? {
              ...s,
              performance_score:     data.result.performance_score,
              trust_score:           data.result.trust_score,
              suspicious_percentage: data.result.suspicious_percentage,
              risk_level:            data.result.risk_level,
              hiring_signal:         data.result.hiring_signal,
              score_breakdown:       data.result.score_breakdown,
              risk_triggers:         data.result.risk_triggers,
              decision_summary:      data.result.decision_summary,
              recommendation_reason: data.result.recommendation_reason,
              ai_summary:            data.result.decision_summary,
              strengths:             data.result.strengths,
              areas_for_improvement: data.result.weaknesses,
              major_risk_factors:    data.result.major_risk_factors,
              has_decision_engine:   true,
            }
          : s
      ));
    }
    return data;
  }, []);

  const deCount = sessions.filter(s => s.has_decision_engine).length;

  const sortOptions = [
    { value: 'performance_score',    label: 'Performance Score' },
    { value: 'trust_score',          label: 'Trust Score' },
    { value: 'suspicious_percentage',label: 'Suspicion %' },
    { value: 'risk_level',           label: 'Risk Level' },
    { value: 'created_at',           label: 'Date' },
  ];

  return (
    <div style={S.page}>

      {/* ── Header ───────────────────────────────────────────────────────────── */}
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.pageTitle}><BrainCircuit size={22} color="#818cf8" /> Candidate Performance</h1>
          <p style={S.pageSubtitle}>
            AI Decision Engine — explainable hiring recommendations across all job postings
          </p>
        </div>
        <button onClick={loadSessions} disabled={loading} style={S.refreshBtn}>
          <RefreshCw size={14} style={{ animation: loading ? 'spin 0.9s linear infinite' : 'none' }} />
          Refresh
        </button>
      </div>

      {/* ── Stats bar ─────────────────────────────────────────────────────────── */}
      <div style={S.statsBar}>
        <StatCard icon={<Users size={16} />}      label="Total Candidates"   value={sessions.length} color="#818cf8" />
        <StatCard icon={<BarChart2 size={16} />}  label="Avg Performance"    value={`${stats.avg_performance_score ?? 0}%`} color="#a5b4fc" />
        <StatCard icon={<ShieldCheck size={16} />}label="Avg Trust"          value={`${stats.avg_trust_score ?? 0}%`} color="#34d399" />
        <StatCard icon={<Star size={16} />}       label="Strong Hire"        value={stats.strong_hire_count ?? 0} color="#fbbf24" sub="candidates" />
        <StatCard icon={<ShieldAlert size={16} />}label="High Risk"          value={stats.high_risk_count ?? 0} color="#f87171" sub="candidates" />
        <StatCard icon={<Cpu size={16} />}        label="DE Analyzed"        value={deCount} color="#6ee7b7" sub={`of ${sessions.length}`} />
      </div>

      {/* ── Controls ─────────────────────────────────────────────────────────── */}
      <div style={S.controls}>
        <div style={S.searchWrap}>
          <Search size={14} color="#475569" />
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder="Search candidates…"
            style={S.searchInput}
            onKeyDown={e => e.key === 'Enter' && loadSessions()}
          />
        </div>
        <div style={S.selectWrap}>
          <SortDesc size={13} color="#64748b" />
          <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={S.select}>
            {sortOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select value={sortOrder} onChange={e => setSortOrder(e.target.value)} style={{ ...S.select, width: 80 }}>
            <option value="desc">↓ Desc</option>
            <option value="asc">↑ Asc</option>
          </select>
        </div>
        <div style={S.selectWrap}>
          <Filter size={13} color="#64748b" />
          <select value={riskFilter} onChange={e => setRiskFilter(e.target.value)} style={S.select}>
            <option value="">All Risk Levels</option>
            <option value="LOW">Low Risk</option>
            <option value="MEDIUM">Medium Risk</option>
            <option value="HIGH">High Risk</option>
          </select>
        </div>
      </div>

      {/* ── Content ──────────────────────────────────────────────────────────── */}
      {loading && (
        <div style={S.loadingCenter}>
          <div style={S.spinner} />
          <p style={{ color: '#64748b', fontSize: 14, margin: 0 }}>Loading candidate evaluations…</p>
        </div>
      )}

      {error && !loading && (
        <div style={S.errorBox}>
          <AlertTriangle size={20} color="#f87171" />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && sessions.length === 0 && (
        <div style={S.emptyBox}>
          <BrainCircuit size={40} color="#334155" />
          <p style={{ color: '#475569', fontSize: 14, margin: 0 }}>No completed AI interview sessions found.</p>
          <p style={{ color: '#334155', fontSize: 12, margin: 0 }}>Sessions appear here after candidates complete the AI interview.</p>
        </div>
      )}

      {!loading && !error && sessions.length > 0 && (
        <div style={S.cardList}>
          {sessions.map(s => (
            <CandidateCard
              key={s.session_id}
              session={s}
              onDecision={handleDecision}
              onRerunDecision={handleRerunDecision}
            />
          ))}
        </div>
      )}

      <style>{`
        @keyframes spin   { to { transform: rotate(360deg); } }
        @keyframes fadeIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
      `}</style>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// STYLES
// ─────────────────────────────────────────────────────────────────────────────

const S = {
  page: { padding: '32px 36px', minHeight: '100vh', background: 'linear-gradient(135deg, #080818 0%, #0f172a 45%, #1e1b4b 100%)', color: '#f1f5f9', fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },

  pageHeader:  { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 32, flexWrap: 'wrap', gap: 20 },
  pageTitle:   { display: 'flex', alignItems: 'center', gap: 12, fontSize: 28, fontWeight: 800, color: '#f8fafc', margin: '0 0 8px', letterSpacing: '-0.02em' },
  pageSubtitle:{ fontSize: 14, color: '#64748b', margin: 0, lineHeight: 1.5 },
  refreshBtn:  { display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', color: '#94a3b8', padding: '10px 20px', borderRadius: 12, fontSize: 14, fontWeight: 500, cursor: 'pointer', transition: 'all 0.2s', backdropFilter: 'blur(8px)' },

  statsBar: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 16, marginBottom: 28 },
  statCard: { display: 'flex', alignItems: 'center', gap: 16, padding: '20px 24px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 20, backdropFilter: 'blur(16px)', boxShadow: '0 8px 32px -12px rgba(0,0,0,0.3), inset 0 0 0 1px rgba(255,255,255,0.04)' },
  statIcon: { width: 48, height: 48, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },

  controls:    { display: 'flex', gap: 14, marginBottom: 28, flexWrap: 'wrap', alignItems: 'center' },
  searchWrap:  { display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 220, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 14, padding: '12px 18px', transition: 'all 0.2s' },
  searchInput: { flex: 1, background: 'none', border: 'none', outline: 'none', color: '#f1f5f9', fontSize: 14 },
  selectWrap:  { display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 14, padding: '12px 18px' },
  select:      { background: 'transparent', border: 'none', outline: 'none', color: '#94a3b8', fontSize: 14, cursor: 'pointer' },

  loadingCenter: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 20, height: 240 },
  spinner:       { width: 36, height: 36, border: '3px solid rgba(99,102,241,0.15)', borderTop: '3px solid #818cf8', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  errorBox:      { display: 'flex', alignItems: 'center', gap: 14, padding: 24, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 16, color: '#f87171', fontSize: 14, boxShadow: '0 8px 24px -8px rgba(239,68,68,0.2)' },
  emptyBox:      { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: '80px 32px', textAlign: 'center' },

  cardList: { display: 'flex', flexDirection: 'column', gap: 20 },

  card: { background: 'rgba(255,255,255,0.03)', border: '1px solid', borderRadius: 24, padding: 28, backdropFilter: 'blur(16px)', transition: 'all 0.3s ease', animation: 'fadeIn 0.3s ease', display: 'flex', flexDirection: 'column', gap: 18, boxShadow: '0 12px 40px -12px rgba(0,0,0,0.25), inset 0 0 0 1px rgba(255,255,255,0.04)' },

  cardHeader:    { display: 'flex', alignItems: 'flex-start', gap: 18 },
  avatarCircle:  { width: 52, height: 52, borderRadius: 16, background: 'linear-gradient(135deg, #6366f1, #8b5cf6, #a855f7)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, fontWeight: 800, color: '#fff', flexShrink: 0, boxShadow: '0 8px 24px -8px rgba(99,102,241,0.4)' },
  candidateName: { fontSize: 18, fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.01em' },
  metaChip:      { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#94a3b8', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 20, padding: '4px 12px', fontWeight: 500 },
  scoresCluster: { display: 'flex', gap: 24, flexShrink: 0 },

  metricsRow:  { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  riskBadge:   { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, padding: '6px 14px', borderRadius: 20, textTransform: 'uppercase', letterSpacing: '0.05em' },
  signalBadge: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, padding: '6px 14px', borderRadius: 20 },

  summarySnippet: { fontSize: 13, color: '#94a3b8', lineHeight: 1.7, margin: 0, fontStyle: 'italic', borderLeft: '4px solid rgba(99,102,241,0.4)', paddingLeft: 16, background: 'rgba(99,102,241,0.04)', borderRadius: '0 12px 12px 0', padding: '12px 16px 12px 16px' },

  actionsRow:  { display: 'flex', alignItems: 'center', gap: 8, paddingTop: 4, flexWrap: 'wrap' },
  expandBtn:   { display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', color: '#94a3b8', padding: '10px 18px', borderRadius: 12, fontSize: 13, fontWeight: 500, cursor: 'pointer', transition: 'all 0.2s' },
  decisionBtn: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s' },

  expandedPanel: { borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: 20, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 16, animation: 'fadeIn 0.25s ease' },
  detailSection: { background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 16, padding: 20 },
  detailTitle:   { display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 14px' },
  bulletItem:    { fontSize: 13, color: '#94a3b8', lineHeight: 1.6, margin: '0 0 6px' },
};

export default CandidatePerformance;

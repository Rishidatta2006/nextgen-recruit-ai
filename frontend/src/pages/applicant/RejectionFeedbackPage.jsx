/**
 * RejectionFeedbackPage.jsx
 * ──────────────────────────
 * Full-page transparent rejection feedback view for applicants.
 * Displays AI-generated insights from the rejection explanation service:
 *   - Stage badge & main reason
 *   - Score vs threshold visual
 *   - Detailed explanation
 *   - Missing skills chips
 *   - Improvement suggestions
 *   - Learning roadmap timeline
 *   - Resume tips
 *   - Reapplication advice
 *   - Candidate-friendly closing message
 */

import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import {
  AlertCircle, ArrowLeft, BookOpen, BrainCircuit, CheckCircle,
  ChevronRight, FileText, Lightbulb, Map, RefreshCw,
  Shield, Target, TrendingUp, XCircle, Zap, Clock, Award,
  MessageSquare
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// STAGE CONFIG
// ─────────────────────────────────────────────────────────────────────────────

const STAGE_CONFIG = {
  ATS: {
    label: 'Resume Screening',
    color: '#f87171',
    bg: 'rgba(248,113,113,0.08)',
    border: 'rgba(248,113,113,0.25)',
    icon: FileText,
    description: 'Your application was reviewed by our Automated Tracking System.',
  },
  EXAM: {
    label: 'Technical Assessment',
    color: '#fbbf24',
    bg: 'rgba(251,191,36,0.08)',
    border: 'rgba(251,191,36,0.25)',
    icon: Target,
    description: 'Your performance on the technical assessment was evaluated.',
  },
  INTERVIEW: {
    label: 'AI Interview',
    color: '#818cf8',
    bg: 'rgba(129,140,248,0.08)',
    border: 'rgba(129,140,248,0.25)',
    icon: BrainCircuit,
    description: 'Your AI interview session was evaluated by our system.',
  },
  RISK: {
    label: 'Integrity Assessment',
    color: '#f97316',
    bg: 'rgba(249,115,22,0.08)',
    border: 'rgba(249,115,22,0.25)',
    icon: Shield,
    description: 'Our automated integrity monitoring flagged signals during your session.',
  },
  FINAL: {
    label: 'Final Decision',
    color: '#a855f7',
    bg: 'rgba(168,85,247,0.08)',
    border: 'rgba(168,85,247,0.25)',
    icon: Award,
    description: 'A final evaluation was made across all stages of your application.',
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────────────────────────────────────

function SectionCard({ icon: Icon, title, color = '#818cf8', children }) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.025)',
      border: '1px solid rgba(255,255,255,0.07)',
      borderRadius: 20,
      padding: '24px 28px',
      display: 'flex',
      flexDirection: 'column',
      gap: 16,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{
          width: 36, height: 36, borderRadius: 10,
          background: `${color}18`, border: `1px solid ${color}30`,
          display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        }}>
          <Icon size={18} color={color} />
        </div>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: '#f8fafc', margin: 0, letterSpacing: '-0.01em' }}>
          {title}
        </h3>
      </div>
      {children}
    </div>
  );
}

function SkillChip({ skill, missing }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600,
      color: missing ? '#fca5a5' : '#a5b4fc',
      background: missing ? 'rgba(248,113,113,0.1)' : 'rgba(129,140,248,0.1)',
      border: `1px solid ${missing ? 'rgba(248,113,113,0.3)' : 'rgba(129,140,248,0.3)'}`,
    }}>
      {missing && <XCircle size={11} />}
      {skill}
    </span>
  );
}

function TimelineStep({ step, index, total }) {
  const colors = ['#818cf8', '#a78bfa', '#c084fc', '#e879f9'];
  const color = colors[index % colors.length];
  const isLast = index === total - 1;
  return (
    <div style={{ display: 'flex', gap: 16 }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{
          width: 32, height: 32, borderRadius: '50%', flexShrink: 0,
          background: `${color}18`, border: `2px solid ${color}50`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 12, fontWeight: 800, color,
        }}>{index + 1}</div>
        {!isLast && <div style={{ width: 2, flex: 1, background: 'rgba(255,255,255,0.06)', marginTop: 4 }} />}
      </div>
      <div style={{ paddingBottom: isLast ? 0 : 20, paddingTop: 4 }}>
        <p style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.6, margin: 0 }}>{step}</p>
      </div>
    </div>
  );
}

function SuggestionItem({ text, index }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 12,
      padding: '12px 16px', borderRadius: 12,
      background: 'rgba(255,255,255,0.025)',
      border: '1px solid rgba(255,255,255,0.05)',
    }}>
      <div style={{
        width: 24, height: 24, borderRadius: 8, flexShrink: 0,
        background: 'rgba(52,211,153,0.12)', border: '1px solid rgba(52,211,153,0.25)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 11, fontWeight: 800, color: '#34d399',
      }}>{index + 1}</div>
      <p style={{ fontSize: 13, color: '#94a3b8', lineHeight: 1.6, margin: 0 }}>{text}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN PAGE
// ─────────────────────────────────────────────────────────────────────────────

const RejectionFeedbackPage = () => {
  const { applicationId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/applicant/application/${applicationId}/rejection-feedback`)
      .then(res => {
        setData(res.data.data);
      })
      .catch(err => {
        setError(err?.response?.data?.detail || 'Failed to load feedback. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [applicationId]);

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60vh', flexDirection: 'column', gap: 16 }}>
      <div style={{
        width: 44, height: 44, border: '3px solid rgba(129,140,248,0.15)',
        borderTop: '3px solid #818cf8', borderRadius: '50%', animation: 'spin 0.8s linear infinite',
      }} />
      <p style={{ color: '#64748b', fontSize: 14 }}>Loading your feedback…</p>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );

  if (error) return (
    <div style={{ maxWidth: 520, margin: '80px auto', textAlign: 'center', padding: '0 24px' }}>
      <div style={{
        background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.2)',
        borderRadius: 20, padding: '40px 32px',
      }}>
        <AlertCircle size={40} color="#f87171" style={{ marginBottom: 16 }} />
        <p style={{ color: '#f87171', fontSize: 16, fontWeight: 600, margin: '0 0 8px' }}>Feedback Not Available</p>
        <p style={{ color: '#94a3b8', fontSize: 14, margin: '0 0 24px' }}>{error}</p>
        <button
          onClick={() => navigate('/applicant/applications')}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)',
            color: '#94a3b8', padding: '10px 20px', borderRadius: 12, fontSize: 14, cursor: 'pointer',
          }}
        >
          <ArrowLeft size={15} /> Back to Applications
        </button>
      </div>
    </div>
  );

  const exp = data.rejection_explanation;
  const stageCfg = STAGE_CONFIG[exp.rejection_stage] || STAGE_CONFIG.FINAL;
  const StageIcon = stageCfg.icon;

  return (
    <div style={{
      maxWidth: 860, margin: '0 auto', padding: '32px 24px 64px',
      fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      color: '#f1f5f9',
    }}>
      {/* ── Back nav ──────────────────────────────────────────────── */}
      <button
        onClick={() => navigate('/applicant/applications')}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 8,
          background: 'transparent', border: 'none',
          color: '#64748b', fontSize: 14, cursor: 'pointer', padding: '0 0 24px', fontWeight: 500,
          transition: 'color 0.2s',
        }}
        onMouseEnter={e => e.currentTarget.style.color = '#94a3b8'}
        onMouseLeave={e => e.currentTarget.style.color = '#64748b'}
      >
        <ArrowLeft size={15} /> Back to Applications
      </button>

      {/* ── Hero header ────────────────────────────────────────────── */}
      <div style={{
        background: `linear-gradient(135deg, rgba(248,113,113,0.06) 0%, rgba(129,140,248,0.06) 100%)`,
        border: '1px solid rgba(255,255,255,0.07)',
        borderRadius: 24, padding: '36px 40px', marginBottom: 28,
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 20, flexWrap: 'wrap' }}>
          <div style={{
            width: 56, height: 56, borderRadius: 16, flexShrink: 0,
            background: `${stageCfg.color}15`, border: `1.5px solid ${stageCfg.color}40`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <StageIcon size={26} color={stageCfg.color} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800, color: '#f8fafc', margin: 0, letterSpacing: '-0.02em' }}>
                Application Feedback
              </h1>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '4px 12px', borderRadius: 20,
                color: stageCfg.color, background: stageCfg.bg, border: `1px solid ${stageCfg.border}`,
                textTransform: 'uppercase', letterSpacing: '0.06em',
              }}>
                {stageCfg.label}
              </span>
            </div>
            <p style={{ fontSize: 14, color: '#64748b', margin: '0 0 12px' }}>
              {data.job_title} · {data.company}
            </p>
            <p style={{ fontSize: 14, color: '#94a3b8', lineHeight: 1.6, margin: 0 }}>
              {stageCfg.description} Below you'll find a transparent, detailed explanation with personalized improvement suggestions.
            </p>
          </div>
        </div>
      </div>

      {/* ── Main reason highlight ───────────────────────────────────── */}
      <div style={{
        background: 'rgba(248,113,113,0.05)', border: '1px solid rgba(248,113,113,0.18)',
        borderRadius: 16, padding: '20px 24px', marginBottom: 28,
        display: 'flex', alignItems: 'flex-start', gap: 14,
      }}>
        <AlertCircle size={20} color="#f87171" style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <p style={{ fontSize: 11, fontWeight: 700, color: '#f87171', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '0 0 6px' }}>
            Summary
          </p>
          <p style={{ fontSize: 15, color: '#fecaca', lineHeight: 1.65, margin: 0, fontWeight: 500 }}>
            {exp.main_reason}
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* ── Score info if available ─────────────────────────────── */}
        {data.ats_score != null && (
          <SectionCard icon={Target} title="Score Overview" color="#818cf8">
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
              {data.ats_score != null && (
                <div style={{
                  flex: 1, minWidth: 140, padding: '16px 20px', borderRadius: 14,
                  background: 'rgba(129,140,248,0.06)', border: '1px solid rgba(129,140,248,0.15)',
                }}>
                  <p style={{ fontSize: 11, color: '#64748b', margin: '0 0 4px', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>
                    ATS Score
                  </p>
                  <p style={{ fontSize: 28, fontWeight: 900, color: data.ats_score >= 60 ? '#34d399' : '#f87171', margin: 0, fontFamily: 'monospace' }}>
                    {Math.round(data.ats_score)}%
                  </p>
                  <p style={{ fontSize: 11, color: '#475569', margin: '4px 0 0' }}>60% required</p>
                </div>
              )}
              {data.exam_score != null && (
                <div style={{
                  flex: 1, minWidth: 140, padding: '16px 20px', borderRadius: 14,
                  background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.15)',
                }}>
                  <p style={{ fontSize: 11, color: '#64748b', margin: '0 0 4px', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>
                    Exam Score
                  </p>
                  <p style={{ fontSize: 28, fontWeight: 900, color: data.exam_score >= 70 ? '#34d399' : '#f87171', margin: 0, fontFamily: 'monospace' }}>
                    {Math.round(data.exam_score)}%
                  </p>
                  <p style={{ fontSize: 11, color: '#475569', margin: '4px 0 0' }}>70% required</p>
                </div>
              )}
            </div>
          </SectionCard>
        )}

        {/* ── Detailed explanation ────────────────────────────────── */}
        <SectionCard icon={MessageSquare} title="Detailed Explanation" color="#a5b4fc">
          <p style={{ fontSize: 14, color: '#94a3b8', lineHeight: 1.8, margin: 0, whiteSpace: 'pre-line' }}>
            {exp.detailed_reason}
          </p>
        </SectionCard>

        {/* ── Missing skills / weak areas grid ───────────────────── */}
        {((exp.missing_skills?.length > 0) || (exp.weak_areas?.length > 0)) && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            {exp.missing_skills?.length > 0 && (
              <SectionCard icon={XCircle} title="Missing Skills" color="#f87171">
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {exp.missing_skills.map((skill, i) => (
                    <SkillChip key={i} skill={skill} missing />
                  ))}
                </div>
              </SectionCard>
            )}
            {exp.weak_areas?.length > 0 && (
              <SectionCard icon={TrendingUp} title="Areas to Strengthen" color="#fbbf24">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {exp.weak_areas.map((area, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <ChevronRight size={14} color="#fbbf24" />
                      <span style={{ fontSize: 13, color: '#fde68a' }}>{area}</span>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}
          </div>
        )}

        {/* ── Required skills (job) ─────────────────────────────── */}
        {data.required_skills?.length > 0 && (
          <SectionCard icon={Zap} title="What This Role Required" color="#34d399">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {data.required_skills.map((skill, i) => (
                <SkillChip key={i} skill={skill} missing={false} />
              ))}
            </div>
          </SectionCard>
        )}

        {/* ── Improvement suggestions ───────────────────────────── */}
        {exp.improvement_suggestions?.length > 0 && (
          <SectionCard icon={Lightbulb} title="Personalized Improvement Suggestions" color="#fbbf24">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {exp.improvement_suggestions.map((s, i) => (
                <SuggestionItem key={i} text={s} index={i} />
              ))}
            </div>
          </SectionCard>
        )}

        {/* ── Learning roadmap ──────────────────────────────────── */}
        {exp.learning_roadmap?.length > 0 && (
          <SectionCard icon={Map} title="Your Learning Roadmap" color="#818cf8">
            <div>
              {exp.learning_roadmap.map((step, i) => (
                <TimelineStep key={i} step={step} index={i} total={exp.learning_roadmap.length} />
              ))}
            </div>
          </SectionCard>
        )}

        {/* ── Resume tips ───────────────────────────────────────── */}
        {exp.resume_suggestions?.length > 0 && (
          <SectionCard icon={FileText} title="Resume Improvement Tips" color="#34d399">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {exp.resume_suggestions.map((tip, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <CheckCircle size={15} color="#34d399" style={{ flexShrink: 0, marginTop: 2 }} />
                  <p style={{ fontSize: 13, color: '#94a3b8', lineHeight: 1.6, margin: 0 }}>{tip}</p>
                </div>
              ))}
            </div>
          </SectionCard>
        )}

        {/* ── Reapply advice ────────────────────────────────────── */}
        {exp.reapply_advice && (
          <SectionCard icon={RefreshCw} title="When & How to Reapply" color="#6ee7b7">
            <div style={{
              background: 'rgba(52,211,153,0.05)', border: '1px solid rgba(52,211,153,0.15)',
              borderRadius: 12, padding: '16px 20px',
            }}>
              <p style={{ fontSize: 14, color: '#6ee7b7', lineHeight: 1.7, margin: 0 }}>
                {exp.reapply_advice}
              </p>
            </div>
          </SectionCard>
        )}

        {/* ── Candidate-friendly closing message ────────────────── */}
        {exp.candidate_friendly_message && (
          <div style={{
            background: 'linear-gradient(135deg, rgba(99,102,241,0.08) 0%, rgba(168,85,247,0.08) 100%)',
            border: '1px solid rgba(129,140,248,0.2)',
            borderRadius: 20, padding: '28px 32px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <BookOpen size={18} color="#818cf8" />
              <p style={{ fontSize: 13, fontWeight: 700, color: '#818cf8', margin: 0, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                A Message for You
              </p>
            </div>
            <p style={{ fontSize: 15, color: '#c7d2fe', lineHeight: 1.8, margin: 0, fontStyle: 'italic' }}>
              "{exp.candidate_friendly_message}"
            </p>
          </div>
        )}
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity:0; transform:translateY(16px); } to { opacity:1; transform:translateY(0); } }
      `}</style>
    </div>
  );
};

export default RejectionFeedbackPage;

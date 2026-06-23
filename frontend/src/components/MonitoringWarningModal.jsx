/**
 * MonitoringWarningModal.jsx — v2.0
 * -----------------------------------
 * Full-screen warning modal for behavioral policy violations.
 *
 * Severity levels:
 *   1 → yellow  "Please stay focused"   — first warning
 *   2 → orange  "Final warning"         — second warning
 *   3 → red     "Interview terminated"  — third warning (terminal)
 *
 * Props:
 *   warningNumber  : 1|2|3
 *   warningType    : string (e.g. "Tab / Window Switch", "Multiple Faces Detected")
 *   warningReason  : string (detailed reason, e.g. "Tab switch or window focus lost")
 *   onAcknowledge  : fn()  — called when candidate clicks "I Understand"
 *   isTerminal     : bool
 *   onDone         : fn()  — called on terminal "Return to Dashboard"
 */

import React, { useEffect } from 'react';
import { AlertTriangle, ShieldAlert, XOctagon, Eye, Info } from 'lucide-react';

const SEVERITY = {
  1: {
    icon:      <AlertTriangle size={40} />,
    color:     '#fbbf24',
    bg:        'rgba(251,191,36,0.08)',
    border:    'rgba(251,191,36,0.3)',
    glow:      '0 0 60px rgba(251,191,36,0.15)',
    title:     'Behavioral Notice',
    badge:     'WARNING 1 OF 3',
    message:   'Suspicious activity has been detected. Please remain focused on the interview screen. Further violations may affect your assessment.',
    btnText:   'I Understand — Continue Interview',
    btnColor:  '#fbbf24',
    btnBg:     'rgba(251,191,36,0.15)',
    btnBorder: 'rgba(251,191,36,0.4)',
  },
  2: {
    icon:      <ShieldAlert size={40} />,
    color:     '#f97316',
    bg:        'rgba(249,115,22,0.08)',
    border:    'rgba(249,115,22,0.3)',
    glow:      '0 0 60px rgba(249,115,22,0.15)',
    title:     'Final Warning',
    badge:     'WARNING 2 OF 3',
    message:   'This is your FINAL warning. Another violation will automatically terminate this interview session. Ensure no other tabs are open and your camera is visible.',
    btnText:   'I Understand — This Is My Final Warning',
    btnColor:  '#f97316',
    btnBg:     'rgba(249,115,22,0.15)',
    btnBorder: 'rgba(249,115,22,0.4)',
  },
  3: {
    icon:      <XOctagon size={40} />,
    color:     '#ef4444',
    bg:        'rgba(239,68,68,0.08)',
    border:    'rgba(239,68,68,0.3)',
    glow:      '0 0 80px rgba(239,68,68,0.2)',
    title:     'Interview Terminated',
    badge:     'SESSION ENDED',
    message:   'Your interview session has been terminated due to repeated behavioral policy violations. Your responses have been saved and will be reviewed alongside a full behavioral report.',
    btnText:   null,
    btnColor:  null,
    btnBg:     null,
    btnBorder: null,
  },
};

// Map raw event types to tidy display labels
const TYPE_LABEL = {
  'Tab / Window Switch':       'TAB SWITCH',
  'Tab Switch':                'TAB SWITCH',
  'TAB_SWITCH':                'TAB SWITCH',
  'FULLSCREEN_EXIT':           'FULLSCREEN EXIT',
  'Multiple Faces Detected':   'MULTIPLE FACES',
  'MULTIPLE_FACES':            'MULTIPLE FACES',
  'NO_FACE':                   'NO FACE DETECTED',
  'Face Not Detected':         'NO FACE DETECTED',
  'MOBILE_DETECTED':           'MOBILE DETECTED',
  'Copy Detected':             'COPY DETECTED',
  'Paste Detected':            'PASTE DETECTED',
  'AUDIO_DETECTED':            'SUSPICIOUS AUDIO',
  'Inactivity Detected':       'INACTIVITY',
};

const MonitoringWarningModal = ({
  warningNumber = 1,
  warningType = 'Behavioral Violation',
  warningReason = '',
  onAcknowledge,
  isTerminal = false,
  onDone,
}) => {
  const level    = SEVERITY[Math.min(3, Math.max(1, warningNumber))];
  const terminal = isTerminal || warningNumber >= 3;
  const typeLabel = TYPE_LABEL[warningType] || warningType.toUpperCase();

  // Prevent body scroll while modal open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  // Warning count dots
  const dots = [1, 2, 3].map(n => (
    <div
      key={n}
      style={{
        width: 10, height: 10, borderRadius: '50%',
        background: n <= warningNumber ? level.color : 'rgba(255,255,255,0.12)',
        boxShadow: n <= warningNumber ? `0 0 8px ${level.color}88` : 'none',
        transition: 'all 0.3s',
      }}
    />
  ));

  return (
    <div style={styles.overlay}>
      {/* Blurred backdrop */}
      <div style={{ ...styles.backdrop, background: level.bg }} />

      <div style={{
        ...styles.modal,
        borderColor: level.border,
        boxShadow: `${level.glow}, 0 24px 80px rgba(0,0,0,0.6)`,
      }}>

        {/* Glow ring */}
        <div style={{
          ...styles.iconRing,
          color: level.color,
          border: `2px solid ${level.border}`,
          boxShadow: `0 0 30px ${level.color}33`,
        }}>
          {React.cloneElement(level.icon, { color: level.color })}
        </div>

        {/* Badge + dots row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{
            ...styles.badge,
            color: level.color,
            background: `${level.color}18`,
            border: `1px solid ${level.border}`,
          }}>
            {level.badge}
          </span>
          <div style={{ display: 'flex', gap: 5 }}>{dots}</div>
        </div>

        {/* Title */}
        <h2 style={{ ...styles.title, color: level.color }}>{level.title}</h2>

        {/* Violation type chip */}
        <div style={styles.violationChip}>
          <Eye size={12} color={level.color} />
          <span style={{ ...styles.violationLabel, color: level.color }}>
            {typeLabel}
          </span>
        </div>

        {/* Specific reason (if provided) */}
        {warningReason && (
          <div style={styles.reasonBox}>
            <Info size={13} color="rgba(255,255,255,0.45)" style={{ flexShrink: 0 }} />
            <span style={styles.reasonText}>{warningReason}</span>
          </div>
        )}

        {/* Message */}
        <p style={styles.message}>{level.message}</p>

        {/* Policy reminder */}
        {!terminal && (
          <div style={styles.policyBox}>
            <p style={styles.policyText}>
              📋 <strong>Monitoring Policy:</strong> This interview uses AI-assisted behavioral
              monitoring including camera presence, browser focus, and activity tracking.
              These signals are used as <em>risk indicators</em>, not definitive determinations.
            </p>
          </div>
        )}

        {/* Action */}
        {!terminal ? (
          <button
            onClick={onAcknowledge}
            style={{
              ...styles.btn,
              color:      level.btnColor,
              background: level.btnBg,
              border:     `1px solid ${level.btnBorder}`,
            }}
          >
            {level.btnText}
          </button>
        ) : (
          <button
            onClick={onDone}
            style={{
              ...styles.btn,
              color:      '#ef4444',
              background: 'rgba(239,68,68,0.1)',
              border:     '1px solid rgba(239,68,68,0.3)',
            }}
          >
            Return to Dashboard
          </button>
        )}
      </div>
    </div>
  );
};

const styles = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 9999,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
  },
  backdrop: { position: 'absolute', inset: 0 },
  modal: {
    position: 'relative', zIndex: 1,
    background: 'rgba(8,11,20,0.96)',
    border: '1px solid',
    borderRadius: 24,
    padding: '44px 40px',
    maxWidth: 520, width: '90%',
    display: 'flex', flexDirection: 'column',
    alignItems: 'center', gap: 18,
    animation: 'modalIn 0.3s cubic-bezier(0.34,1.56,0.64,1)',
  },
  iconRing: {
    width: 88, height: 88, borderRadius: '50%',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    background: 'rgba(255,255,255,0.03)',
    animation: 'iconPulse 2s ease-in-out infinite',
  },
  badge: {
    fontSize: 10, fontWeight: 800,
    letterSpacing: '0.12em',
    padding: '4px 12px', borderRadius: 20,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 24, fontWeight: 800,
    margin: 0, textAlign: 'center',
  },
  violationChip: {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '5px 14px', borderRadius: 20,
    background: 'rgba(255,255,255,0.05)',
    border: '1px solid rgba(255,255,255,0.10)',
  },
  violationLabel: {
    fontSize: 11, fontWeight: 800,
    letterSpacing: '0.10em', textTransform: 'uppercase',
  },
  reasonBox: {
    display: 'flex', alignItems: 'flex-start', gap: 8,
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: 10, padding: '10px 14px',
    width: '100%',
  },
  reasonText: {
    fontSize: 12, color: 'rgba(255,255,255,0.55)',
    lineHeight: 1.6, fontStyle: 'italic',
  },
  message: {
    fontSize: 14, color: 'rgba(255,255,255,0.75)',
    lineHeight: 1.7, textAlign: 'center', margin: 0,
  },
  policyBox: {
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: 12, padding: '12px 16px', width: '100%',
  },
  policyText: {
    fontSize: 11, color: 'rgba(255,255,255,0.45)',
    lineHeight: 1.6, margin: 0, textAlign: 'center',
  },
  btn: {
    padding: '14px 28px', borderRadius: 12,
    fontSize: 13, fontWeight: 700, cursor: 'pointer',
    transition: 'all 0.2s', letterSpacing: '0.02em',
    marginTop: 4, width: '100%', textAlign: 'center',
  },
};

export default MonitoringWarningModal;

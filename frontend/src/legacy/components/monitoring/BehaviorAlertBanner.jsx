import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, ShieldCheck } from 'lucide-react';

/**
 * BehaviorAlertBanner
 * --------------------
 * Floating banner shown to the candidate when risk level is elevated.
 * Slides in from the top, auto-hides after 6 s, reappears on next escalation.
 *
 * Props:
 *   riskLevel  — 'safe' | 'suspicious' | 'high_risk'
 *   warnings   — cumulative warning count
 *   score      — 0–100 numeric cheating score
 */
const BehaviorAlertBanner = ({ riskLevel = 'safe', warnings = 0, score = 0 }) => {
  const [visible, setVisible] = useState(false);
  const [prevRisk, setPrevRisk] = useState('safe');

  useEffect(() => {
    if (riskLevel !== 'safe' && riskLevel !== prevRisk) {
      setVisible(true);
      setPrevRisk(riskLevel);
      const t = setTimeout(() => setVisible(false), 6000);
      return () => clearTimeout(t);
    }
  }, [riskLevel, prevRisk]);

  if (riskLevel === 'safe' && warnings === 0) return null;

  const config = {
    safe: {
      bg: 'from-green-600/90 to-emerald-700/90',
      border: 'border-green-400/30',
      icon: <ShieldCheck size={20} />,
      title: 'Behavior Normal',
      sub: 'Keep coding — all good.',
    },
    suspicious: {
      bg: 'from-amber-500/90 to-orange-600/90',
      border: 'border-amber-400/30',
      icon: <AlertTriangle size={20} />,
      title: 'Suspicious Activity Detected',
      sub: 'Unusual behavior patterns logged. Continue normally to clear this.',
    },
    high_risk: {
      bg: 'from-red-600/90 to-rose-700/90',
      border: 'border-red-400/30',
      icon: <ShieldAlert size={20} />,
      title: '⚠ High Risk Alert',
      sub: 'Multiple violations detected. Your session is being reviewed by a recruiter.',
    },
  };

  const c = config[riskLevel] || config.safe;

  return (
    <div
      className={`
        fixed top-4 left-1/2 -translate-x-1/2 z-[9999]
        transition-all duration-500 ease-out
        ${visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-6 pointer-events-none'}
      `}
      role="alert"
      aria-live="assertive"
    >
      <div
        className={`
          flex items-center gap-4 px-6 py-3 rounded-2xl
          bg-gradient-to-r ${c.bg}
          border ${c.border} backdrop-blur-md
          text-white shadow-2xl shadow-black/30
          min-w-[360px] max-w-[520px]
        `}
      >
        <div className="shrink-0 opacity-90">{c.icon}</div>
        <div className="flex-1">
          <p className="font-bold text-sm leading-tight">{c.title}</p>
          <p className="text-xs mt-0.5 opacity-80 leading-snug">{c.sub}</p>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-lg font-black tabular-nums">{Math.round(score)}</div>
          <div className="text-[10px] uppercase tracking-wider opacity-70">risk score</div>
        </div>
      </div>

      {/* Progress bar that drains over 6s */}
      {visible && (
        <div className="mt-1.5 h-0.5 bg-white/20 rounded-full overflow-hidden mx-2">
          <div
            className="h-full bg-white/60 rounded-full"
            style={{ animation: 'drain 6s linear forwards' }}
          />
        </div>
      )}

      <style>{`
        @keyframes drain { from { width: 100% } to { width: 0% } }
      `}</style>
    </div>
  );
};

/**
 * MiniRiskBadge
 * -------------
 * Compact inline badge for the exam header bar.
 */
export const MiniRiskBadge = ({ riskLevel = 'safe', score = 0, warnings = 0 }) => {
  const styles = {
    safe:       'bg-green-500/10 text-green-400 border-green-500/20',
    suspicious: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    high_risk:  'bg-red-500/10  text-red-400  border-red-500/20 animate-pulse',
  };

  const labels = { safe: 'Safe', suspicious: 'Suspicious', high_risk: 'High Risk' };

  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold ${styles[riskLevel] || styles.safe}`}>
      <div className={`w-1.5 h-1.5 rounded-full ${riskLevel === 'safe' ? 'bg-green-400' : riskLevel === 'suspicious' ? 'bg-amber-400' : 'bg-red-400'}`} />
      {labels[riskLevel] || 'Safe'}
      {warnings > 0 && <span className="opacity-70">· {warnings}w</span>}
    </div>
  );
};

export default BehaviorAlertBanner;

/**
 * QuestionTimer.jsx
 * ------------------
 * SVG arc countdown timer for AI interview questions.
 *
 * Props:
 *   durationSeconds : number  — total time for this question
 *   onExpire        : fn()   — called when timer hits 0
 *   paused          : bool   — pause countdown (e.g. during processing)
 *   size            : number — SVG size in px (default 120)
 *
 * Visual:
 *   - Full arc = green (#34d399)
 *   - 50% remaining = yellow (#fbbf24)
 *   - 20% remaining = red/pulsing (#ef4444)
 *   - Shows MM:SS or :SS countdown
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';

const QuestionTimer = ({ durationSeconds = 90, onExpire, paused = false, size = 120 }) => {
  const [timeLeft, setTimeLeft]     = useState(durationSeconds);
  const [expired, setExpired]       = useState(false);
  const intervalRef                 = useRef(null);
  const onExpireRef                 = useRef(onExpire);

  // Keep ref current without re-running effect
  useEffect(() => { onExpireRef.current = onExpire; }, [onExpire]);

  // Reset when durationSeconds changes (new question)
  useEffect(() => {
    setTimeLeft(durationSeconds);
    setExpired(false);
  }, [durationSeconds]);

  // Countdown tick
  useEffect(() => {
    if (paused || expired) {
      clearInterval(intervalRef.current);
      return;
    }
    clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) {
          clearInterval(intervalRef.current);
          setExpired(true);
          setTimeout(() => onExpireRef.current?.(), 0);
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(intervalRef.current);
  }, [paused, expired]);

  // SVG arc math
  const r       = size / 2 - 10;
  const circ    = 2 * Math.PI * r;
  const ratio   = Math.max(0, timeLeft / durationSeconds);
  const offset  = circ * (1 - ratio);

  // Color based on ratio
  const color = ratio > 0.5 ? '#34d399'
    : ratio > 0.2 ? '#fbbf24'
    : '#ef4444';

  const isPulsing = ratio <= 0.2 && !expired;

  // Format time display
  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;
  const display = mins > 0
    ? `${mins}:${secs.toString().padStart(2, '0')}`
    : `:${secs.toString().padStart(2, '0')}`;

  const fontSize = size < 100 ? 14 : 18;

  return (
    <div style={{ position: 'relative', display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{
          transform: 'rotate(-90deg)',
          animation: isPulsing ? 'timerPulse 0.8s ease-in-out infinite' : 'none',
          filter: isPulsing ? `drop-shadow(0 0 6px ${color}88)` : 'none',
        }}
      >
        {/* Track */}
        <circle
          cx={size / 2} cy={size / 2} r={r}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={8}
        />
        {/* Progress arc */}
        <circle
          cx={size / 2} cy={size / 2} r={r}
          fill="none"
          stroke={expired ? 'rgba(239,68,68,0.4)' : color}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={expired ? circ : offset}
          style={{ transition: 'stroke-dashoffset 0.9s linear, stroke 0.4s ease' }}
        />
        {/* Center text — rotate back so text is upright */}
        <g transform={`rotate(90 ${size / 2} ${size / 2})`}>
          <text
            x={size / 2} y={size / 2}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={expired ? '#ef4444' : color}
            fontSize={fontSize}
            fontWeight="800"
            fontFamily="'JetBrains Mono', 'Courier New', monospace"
          >
            {expired ? '0:00' : display}
          </text>
        </g>
      </svg>

      {/* Label below */}
      <span style={{
        fontSize: 10,
        color: expired ? '#ef4444' : 'rgba(255,255,255,0.4)',
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        fontWeight: 600,
      }}>
        {expired ? 'TIME UP' : 'TIME LEFT'}
      </span>

      <style>{`
        @keyframes timerPulse {
          0%, 100% { opacity: 1; transform: scale(1) rotate(-90deg); }
          50%       { opacity: 0.7; transform: scale(0.97) rotate(-90deg); }
        }
      `}</style>
    </div>
  );
};

export default QuestionTimer;

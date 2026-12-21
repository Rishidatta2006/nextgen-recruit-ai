/**
 * AvatarAssistant.jsx
 * --------------------
 * A subtle, professional 2D animated AI interview avatar.
 *
 * States:
 *   idle      — gentle floating animation, calm presence
 *   speaking  — mouth/wave animation, soft pulsing ring
 *   listening — microphone-active indicator, waveform bars
 *
 * Implementation: pure CSS keyframe animations on SVG shapes.
 * No external libraries, no Lottie, no npm installs needed.
 * Non-creepy, abstract AI assistant aesthetic.
 */

import React, { useEffect, useRef } from 'react';

const AvatarAssistant = ({ state = 'idle', size = 220 }) => {
  // state: 'idle' | 'speaking' | 'listening'
  const isIdle      = state === 'idle';
  const isSpeaking  = state === 'speaking';
  const isListening = state === 'listening';

  return (
    <div style={styles.wrapper}>
      {/* Outer pulse ring — only when speaking */}
      {isSpeaking && (
        <>
          <div style={{ ...styles.ring, animationDelay: '0s' }} />
          <div style={{ ...styles.ring, animationDelay: '0.4s', opacity: 0.4 }} />
        </>
      )}
      {/* Listening ring */}
      {isListening && (
        <div style={styles.listenRing} />
      )}

      {/* Main avatar SVG */}
      <div style={{
        ...styles.avatarContainer,
        animation: isIdle ? 'avatarFloat 3s ease-in-out infinite' : 'none',
        transform: isSpeaking ? 'scale(1.03)' : 'scale(1)',
        transition: 'transform 0.3s ease',
      }}>
        <svg
          width={size}
          height={size}
          viewBox="0 0 200 200"
          xmlns="http://www.w3.org/2000/svg"
          style={{ filter: 'drop-shadow(0 8px 32px rgba(99,102,241,0.35))' }}
        >
          {/* Gradient definitions */}
          <defs>
            <radialGradient id="bodyGrad" cx="50%" cy="40%" r="55%">
              <stop offset="0%" stopColor="#818cf8" />
              <stop offset="100%" stopColor="#4f46e5" />
            </radialGradient>
            <radialGradient id="faceGrad" cx="50%" cy="35%" r="60%">
              <stop offset="0%" stopColor="#e0e7ff" />
              <stop offset="100%" stopColor="#c7d2fe" />
            </radialGradient>
            <radialGradient id="eyeGrad" cx="30%" cy="30%" r="60%">
              <stop offset="0%" stopColor="#a5b4fc" />
              <stop offset="100%" stopColor="#4338ca" />
            </radialGradient>
            <linearGradient id="glowGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#6366f1" stopOpacity="0.6" />
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.3" />
            </linearGradient>
            <filter id="softGlow">
              <feGaussianBlur stdDeviation="3" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Body / torso */}
          <ellipse cx="100" cy="165" rx="48" ry="28" fill="url(#bodyGrad)" opacity="0.9" />
          <rect x="72" y="140" width="56" height="35" rx="28" fill="url(#bodyGrad)" />

          {/* Neck */}
          <rect x="90" y="130" width="20" height="18" rx="10" fill="#6366f1" />

          {/* Head — main circle */}
          <circle cx="100" cy="105" r="52" fill="url(#bodyGrad)" />

          {/* Face plate */}
          <ellipse cx="100" cy="102" rx="38" ry="42" fill="url(#faceGrad)" />

          {/* Circuit details on head — subtle tech aesthetic */}
          <line x1="52" y1="95" x2="64" y2="95" stroke="#c7d2fe" strokeWidth="1.5" opacity="0.5" />
          <line x1="136" y1="95" x2="148" y2="95" stroke="#c7d2fe" strokeWidth="1.5" opacity="0.5" />
          <circle cx="52" cy="95" r="3" fill="#a5b4fc" opacity="0.6" />
          <circle cx="148" cy="95" r="3" fill="#a5b4fc" opacity="0.6" />

          {/* Eyes */}
          <circle cx="85" cy="97" r="10" fill="url(#eyeGrad)" filter="url(#softGlow)" />
          <circle cx="115" cy="97" r="10" fill="url(#eyeGrad)" filter="url(#softGlow)" />

          {/* Eye shine */}
          <circle cx="88" cy="94" r="3.5" fill="#e0e7ff" opacity="0.8" />
          <circle cx="118" cy="94" r="3.5" fill="#e0e7ff" opacity="0.8" />

          {/* Pupil */}
          <circle cx="85" cy="97" r="5" fill="#312e81" />
          <circle cx="115" cy="97" r="5" fill="#312e81" />

          {/* Eye blink animation overlay */}
          <ellipse
            cx="85" cy="97" rx="10" ry={isSpeaking ? 1.5 : 0}
            fill="#c7d2fe"
            style={{ transition: 'ry 0.1s ease' }}
          />
          <ellipse
            cx="115" cy="97" rx="10" ry={isSpeaking ? 1.5 : 0}
            fill="#c7d2fe"
            style={{ transition: 'ry 0.1s ease' }}
          />

          {/* Mouth — changes shape per state */}
          {isIdle && (
            /* Neutral gentle smile */
            <path
              d="M 88 118 Q 100 126 112 118"
              stroke="#6366f1"
              strokeWidth="2.5"
              fill="none"
              strokeLinecap="round"
            />
          )}
          {isSpeaking && (
            /* Animated talking mouth */
            <g style={{ animation: 'mouthTalk 0.35s ease-in-out infinite alternate' }}>
              <ellipse cx="100" cy="120" rx="10" ry="5" fill="#4338ca" />
              <ellipse cx="100" cy="120" rx="9" ry="4" fill="#312e81" />
              {/* Teeth line */}
              <line x1="91" y1="118" x2="109" y2="118" stroke="#c7d2fe" strokeWidth="1.5" opacity="0.7" />
            </g>
          )}
          {isListening && (
            /* Attentive slight open mouth */
            <ellipse cx="100" cy="120" rx="7" ry="3" fill="#4338ca" />
          )}

          {/* Antenna / sensor on top */}
          <line x1="100" y1="52" x2="100" y2="40" stroke="#a5b4fc" strokeWidth="2" />
          <circle
            cx="100" cy="37" r="5"
            fill={isSpeaking ? '#818cf8' : isListening ? '#34d399' : '#6366f1'}
            style={{
              filter: isSpeaking ? 'drop-shadow(0 0 6px #818cf8)' : isListening ? 'drop-shadow(0 0 6px #34d399)' : 'none',
              transition: 'fill 0.3s, filter 0.3s',
            }}
          />

          {/* Ear details */}
          <ellipse cx="49" cy="105" rx="7" ry="11" fill="#4f46e5" />
          <ellipse cx="49" cy="105" rx="4" ry="7" fill="#6366f1" />
          <ellipse cx="151" cy="105" rx="7" ry="11" fill="#4f46e5" />
          <ellipse cx="151" cy="105" rx="4" ry="7" fill="#6366f1" />
        </svg>
      </div>

      {/* ── Listening waveform bars ───────────────────────────── */}
      {isListening && (
        <div style={styles.waveformContainer}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              style={{
                ...styles.waveBar,
                animationDelay: `${i * 0.09}s`,
                height: `${14 + Math.sin(i) * 8}px`,
              }}
            />
          ))}
        </div>
      )}

      {/* ── Speaking sound wave lines ────────────────────────── */}
      {isSpeaking && (
        <div style={styles.speakWaveContainer}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              style={{
                ...styles.speakBar,
                animationDelay: `${i * 0.12}s`,
              }}
            />
          ))}
        </div>
      )}

      {/* State label */}
      <div style={styles.stateBadge}>
        <span style={{
          ...styles.stateDot,
          background: isSpeaking ? '#818cf8' : isListening ? '#34d399' : '#94a3b8',
          boxShadow: isSpeaking ? '0 0 8px #818cf8' : isListening ? '0 0 8px #34d399' : 'none',
        }} />
        <span style={styles.stateLabel}>
          {isSpeaking ? 'AI Speaking' : isListening ? 'Listening...' : 'Ready'}
        </span>
      </div>

      {/* CSS keyframes via style tag */}
      <style>{`
        @keyframes avatarFloat {
          0%, 100% { transform: translateY(0px); }
          50%       { transform: translateY(-8px); }
        }
        @keyframes ringPulse {
          0%   { transform: scale(0.95); opacity: 0.6; }
          100% { transform: scale(1.35); opacity: 0; }
        }
        @keyframes listenPulse {
          0%, 100% { transform: scale(1); opacity: 0.5; }
          50%       { transform: scale(1.08); opacity: 0.3; }
        }
        @keyframes waveBounce {
          0%, 100% { transform: scaleY(0.5); }
          50%       { transform: scaleY(1.4); }
        }
        @keyframes speakPulse {
          0%, 100% { transform: scaleY(0.4); opacity: 0.5; }
          50%       { transform: scaleY(1.0); opacity: 1; }
        }
        @keyframes mouthTalk {
          0%   { transform: scaleY(0.6); }
          100% { transform: scaleY(1.4); }
        }
      `}</style>
    </div>
  );
};

// ── Inline styles ──────────────────────────────────────────────────────────────
const styles = {
  wrapper: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    userSelect: 'none',
  },
  avatarContainer: {
    position: 'relative',
    zIndex: 2,
  },
  ring: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: '240px',
    height: '240px',
    marginTop: '-120px',
    marginLeft: '-120px',
    borderRadius: '50%',
    border: '3px solid rgba(129, 140, 248, 0.5)',
    animation: 'ringPulse 1.2s ease-out infinite',
    zIndex: 1,
  },
  listenRing: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: '250px',
    height: '250px',
    marginTop: '-125px',
    marginLeft: '-125px',
    borderRadius: '50%',
    border: '2px solid rgba(52, 211, 153, 0.4)',
    animation: 'listenPulse 1.8s ease-in-out infinite',
    zIndex: 1,
  },
  waveformContainer: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '36px',
  },
  waveBar: {
    width: '4px',
    borderRadius: '3px',
    background: 'linear-gradient(to top, #10b981, #34d399)',
    animation: 'waveBounce 0.6s ease-in-out infinite alternate',
  },
  speakWaveContainer: {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    height: '32px',
  },
  speakBar: {
    width: '4px',
    height: '24px',
    borderRadius: '3px',
    background: 'linear-gradient(to top, #6366f1, #a5b4fc)',
    animation: 'speakPulse 0.5s ease-in-out infinite alternate',
  },
  stateBadge: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '4px 12px',
    background: 'rgba(255,255,255,0.06)',
    borderRadius: '20px',
    border: '1px solid rgba(255,255,255,0.1)',
    backdropFilter: 'blur(8px)',
  },
  stateDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    display: 'inline-block',
    transition: 'all 0.3s ease',
  },
  stateLabel: {
    fontSize: '12px',
    fontWeight: '500',
    color: 'rgba(255,255,255,0.7)',
    letterSpacing: '0.03em',
  },
};

export default AvatarAssistant;

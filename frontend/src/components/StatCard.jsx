import React from 'react';
import { TrendingUp, TrendingDown } from 'lucide-react';

const StatCard = ({ title, value, icon: Icon, trend, trendUp, subtitle, color }) => {
  const getAccentColor = () => {
    if (color) return color;
    if (trendUp === true) return '#22c55e';
    if (trendUp === false) return '#ef4444';
    return '#6366f1';
  };

  const accentColor = getAccentColor();

  return (
    <div style={styles.card}>
      {/* Top gradient bar */}
      <div style={{
        ...styles.accentBar,
        background: `linear-gradient(90deg, ${accentColor} 0%, ${accentColor}00 100%)`,
      }} />

      {/* Subtle glow */}
      <div style={{
        ...styles.glowBlob,
        background: `radial-gradient(ellipse at 80% 20%, ${accentColor}12 0%, transparent 70%)`,
      }} />

      <div style={styles.body}>
        <div style={styles.left}>
          <p style={styles.title}>{title}</p>
          <div style={styles.valueRow}>
            <h3 style={styles.value}>{value}</h3>
            {trend && (
              <span style={{
                ...styles.trendBadge,
                background: trendUp ? 'rgba(34,197,94,0.1)'  : 'rgba(239,68,68,0.1)',
                color:      trendUp ? '#4ade80'               : '#f87171',
                border:     `1px solid ${trendUp ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)'}`,
              }}>
                {trendUp ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                {trend}
              </span>
            )}
          </div>
          {subtitle && <p style={styles.subtitle}>{subtitle}</p>}
          {trendUp !== undefined && !trend && (
            <div style={{ marginTop: 6 }}>
              {trendUp
                ? <TrendingUp size={13} color="#4ade80" />
                : <TrendingDown size={13} color="#f87171" />}
            </div>
          )}
        </div>

        {Icon && (
          <div style={{
            ...styles.iconBox,
            background: `linear-gradient(135deg, ${accentColor}18 0%, ${accentColor}08 100%)`,
            border: `1px solid ${accentColor}22`,
          }}>
            <Icon size={22} style={{ color: accentColor }} />
          </div>
        )}
      </div>
    </div>
  );
};

const styles = {
  card: {
    position: 'relative',
    background: '#1a2236',
    borderRadius: 16,
    border: '1px solid rgba(148,163,184,0.08)',
    padding: '20px 22px',
    overflow: 'hidden',
    transition: 'transform 0.2s ease, box-shadow 0.2s ease',
    cursor: 'default',
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  glowBlob: {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
  },
  body: {
    position: 'relative',
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  left: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 12,
    fontWeight: 600,
    color: '#94a3b8',
    margin: '0 0 10px',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
  },
  valueRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  value: {
    fontSize: 28,
    fontWeight: 700,
    color: '#e2e8f0',
    margin: 0,
    letterSpacing: '-0.02em',
    lineHeight: 1.1,
  },
  trendBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    fontWeight: 600,
    padding: '3px 8px',
    borderRadius: 20,
  },
  subtitle: {
    fontSize: 12,
    color: '#94a3b8',
    margin: '6px 0 0',
  },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 13,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
};

export default StatCard;

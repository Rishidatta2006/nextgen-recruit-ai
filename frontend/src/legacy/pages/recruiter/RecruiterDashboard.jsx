import React, { useEffect, useState, useContext } from 'react';
import StatCard from '../../components/StatCard';
import ChartCard from '../../components/ChartCard';
import { Briefcase, Users, CheckSquare, Award, Video, ArrowRight, Target, TrendingUp, Clock } from 'lucide-react';
import Reveal from '../../components/animations/Reveal';
import TiltCard from '../../components/animations/TiltCard';
import { AuthContext } from '../../context/AuthContext';
import api from '../../services/api';

const RecruiterDashboard = () => {
  const { user } = useContext(AuthContext);
  const [stats, setStats] = useState({
    total_jobs_posted: 0, total_applicants: 0,
    shortlisted_candidates: 0, interviews_scheduled: 0, selected_candidates: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/recruiter/dashboard')
      .then(res => setStats(res.data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const hiringFunnelData = {
    labels: ['Total Applicants', 'Shortlisted', 'Interviewed', 'Hired'],
    datasets: [{
      label: 'Candidates',
      data: [stats.total_applicants, stats.shortlisted_candidates, stats.interviews_scheduled, stats.selected_candidates],
      backgroundColor: ['#334155', '#6366f1', '#3b82f6', '#22c55e'],
      borderWidth: 0,
      borderRadius: 6,
    }],
  };

  const conversionRate = stats.total_applicants > 0
    ? Math.round((stats.selected_candidates / stats.total_applicants) * 100)
    : 0;

  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  };

  return (
    <div className="page-enter" style={S.page}>
      {/* Hero */}
      <div style={S.hero}>
        <div style={S.heroLeft}>
          <div style={S.greetingBadge}>
            <Clock size={13} />
            <span>{getGreeting()}</span>
          </div>
          <h1 style={S.heroTitle}>Welcome back, {user?.name?.split(' ')[0] || 'Recruiter'}</h1>
          <p style={S.heroSub}>Monitor your hiring pipeline and manage candidates effectively.</p>
        </div>
        <div style={S.heroActions}>
          <a href="/recruiter/post-job" style={S.btnPrimary}>
            Post New Job
            <ArrowRight size={15} />
          </a>
          <a href="/recruiter/candidate-performance" style={S.btnSecondary}>
            View Candidates
          </a>
        </div>
      </div>

      {loading ? (
        <div style={S.loadingBox}>
          <div style={S.spinner} />
          <p style={S.loadingText}>Loading dashboard...</p>
        </div>
      ) : (
        <>
          {/* Stats */}
          <div style={S.statsGrid}>
            <Reveal delay={0}><TiltCard><StatCard title="Jobs Posted"      value={stats.total_jobs_posted}        icon={Briefcase}   color="#3b82f6" /></TiltCard></Reveal>
            <Reveal delay={100}><TiltCard><StatCard title="Total Applicants" value={stats.total_applicants}          icon={Users}       color="#8b5cf6" /></TiltCard></Reveal>
            <Reveal delay={200}><TiltCard><StatCard title="Shortlisted"      value={stats.shortlisted_candidates}    icon={CheckSquare} color="#f59e0b" /></TiltCard></Reveal>
            <Reveal delay={300}><TiltCard><StatCard title="Interviews"       value={stats.interviews_scheduled}      icon={Video}       color="#06b6d4" /></TiltCard></Reveal>
            <Reveal delay={400}><TiltCard><StatCard title="Hired"            value={stats.selected_candidates}       icon={Award}       trendUp={true} color="#22c55e" /></TiltCard></Reveal>
          </div>

          {/* Charts */}
          <div style={S.chartsGrid}>
            <Reveal delay={500}>
              <div style={{ minWidth: 0 }}>
                <ChartCard
                  title="Hiring Funnel"
                  subtitle="Candidate progression through stages"
                  type="bar"
                  data={hiringFunnelData}
                  options={{ indexAxis: 'y', scales: { x: { display: false }, y: { grid: { display: false } } } }}
                />
              </div>
            </Reveal>

            <div style={S.insightsPanel}>
              <div style={S.panelHeader}>
                <span style={S.panelTitle}>Quick Insights</span>
              </div>
              <div style={S.insightList}>
                {[
                  { icon: <Target size={18} />, value: `${conversionRate}%`,  label: 'Conversion Rate',  color: '#22c55e' },
                  { icon: <TrendingUp size={18} />, value: stats.total_applicants - stats.shortlisted_candidates - stats.selected_candidates, label: 'Pending Reviews', color: '#6366f1' },
                  { icon: <Video size={18} />, value: stats.interviews_scheduled, label: 'Active Interviews', color: '#f59e0b' },
                ].map((item, i) => (
                  <Reveal key={i} delay={600 + (i * 100)}>
                    <div className="hover:bg-white/5 transition-colors" style={S.insightRow}>
                      <div style={{ ...S.insightIcon, color: item.color, background: `${item.color}14` }}>
                        {item.icon}
                      </div>
                      <div>
                        <div style={{ ...S.insightVal, color: item.color }}>{item.value}</div>
                        <div style={S.insightLabel}>{item.label}</div>
                      </div>
                    </div>
                  </Reveal>
                ))}
              </div>
              <div style={S.panelFooter}>
                <a href="/recruiter/candidate-performance" style={S.footerLink}>
                  View All Candidates <ArrowRight size={13} />
                </a>
              </div>
            </div>
          </div>

          {/* Action cards */}
          <div style={S.actionsGrid}>
            {[
              { title: 'Post a New Job', text: 'Create a job listing to attract top talent.', href: '/recruiter/post-job', btn: 'Create Job', gradient: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)', icon: <Briefcase size={22} /> },
              { title: 'Review Applicants', text: 'Check the latest applications for your open positions.', href: '/recruiter/applicants', btn: 'View Applicants', gradient: 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)', icon: <Users size={22} /> },
            ].map((card, i) => (
              <Reveal key={i} delay={700 + (i * 100)}>
                <TiltCard maxTilt={3}>
                  <div className="hover:bg-[#1e293b]" style={S.actionCard}>
                    <div style={{ ...S.actionIconBox, background: card.gradient }}>
                      {React.cloneElement(card.icon, { color: '#fff' })}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h4 style={S.actionTitle}>{card.title}</h4>
                      <p style={S.actionText}>{card.text}</p>
                    </div>
                    <a href={card.href} style={S.actionBtn}>{card.btn}</a>
                  </div>
                </TiltCard>
              </Reveal>
            ))}
          </div>
        </>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
};

const S = {
  page: { maxWidth: 1200, margin: '0 auto' },
  hero: {
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 24,
    marginBottom: 32,
    flexWrap: 'wrap',
    padding: '28px 32px 24px',
    background: 'linear-gradient(135deg, rgba(59,130,246,0.05) 0%, rgba(99,102,241,0.03) 100%)',
    borderRadius: 20,
    border: '1px solid rgba(148,163,184,0.07)',
    marginTop: -4,
  },
  heroLeft: { flex: 1, minWidth: 260 },
  greetingBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '5px 12px',
    background: 'rgba(99,102,241,0.1)',
    border: '1px solid rgba(99,102,241,0.2)',
    borderRadius: 20,
    fontSize: 12,
    fontWeight: 500,
    color: '#818cf8',
    marginBottom: 12,
  },
  heroTitle: {
    fontSize: 26,
    fontWeight: 700,
    color: '#e2e8f0',
    margin: '0 0 8px',
    letterSpacing: '-0.02em',
  },
  heroSub: { fontSize: 14, color: '#64748b', margin: 0, lineHeight: 1.5 },
  heroActions: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  btnPrimary: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    padding: '10px 18px',
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    color: '#fff',
    fontSize: 13.5,
    fontWeight: 600,
    borderRadius: 11,
    textDecoration: 'none',
    boxShadow: '0 4px 14px rgba(99,102,241,0.35)',
    transition: 'all 0.2s ease',
  },
  btnSecondary: {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '10px 18px',
    background: 'rgba(255,255,255,0.04)',
    color: '#94a3b8',
    fontSize: 13.5,
    fontWeight: 600,
    borderRadius: 11,
    textDecoration: 'none',
    border: '1px solid rgba(148,163,184,0.12)',
    transition: 'all 0.2s ease',
  },
  loadingBox: {
    display: 'flex', flexDirection: 'column', alignItems: 'center',
    justifyContent: 'center', padding: '80px 24px', gap: 16,
  },
  spinner: {
    width: 36, height: 36,
    border: '3px solid rgba(148,163,184,0.1)',
    borderTopColor: '#6366f1',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  loadingText: { fontSize: 13, color: '#475569', margin: 0 },
  statsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
    gap: 16,
    marginBottom: 24,
  },
  chartsGrid: {
    display: 'grid',
    gridTemplateColumns: '1.2fr 1fr',
    gap: 20,
    marginBottom: 24,
  },
  insightsPanel: {
    background: '#1a2236',
    borderRadius: 16,
    border: '1px solid rgba(148,163,184,0.08)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  panelHeader: {
    padding: '16px 20px',
    borderBottom: '1px solid rgba(148,163,184,0.07)',
  },
  panelTitle: { fontSize: 14, fontWeight: 600, color: '#e2e8f0' },
  insightList: { flex: 1, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 },
  insightRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    padding: '12px 14px',
    background: 'rgba(0,0,0,0.15)',
    borderRadius: 12,
    border: '1px solid rgba(148,163,184,0.05)',
  },
  insightIcon: {
    width: 40, height: 40, borderRadius: 11,
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  insightVal: { fontSize: 20, fontWeight: 700, lineHeight: 1.2 },
  insightLabel: { fontSize: 11, color: '#64748b', marginTop: 2 },
  panelFooter: { padding: '12px 20px', borderTop: '1px solid rgba(148,163,184,0.07)' },
  footerLink: {
    display: 'inline-flex', alignItems: 'center', gap: 5,
    fontSize: 12, fontWeight: 600, color: '#3b82f6', textDecoration: 'none',
  },
  actionsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
    gap: 16,
  },
  actionCard: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    padding: '20px 22px',
    background: '#1a2236',
    borderRadius: 16,
    border: '1px solid rgba(148,163,184,0.08)',
    flexWrap: 'wrap',
    transition: 'border-color 0.2s ease',
  },
  actionIconBox: {
    width: 48, height: 48, borderRadius: 13,
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  actionTitle: { fontSize: 14, fontWeight: 600, color: '#e2e8f0', margin: '0 0 4px' },
  actionText:  { fontSize: 12, color: '#64748b', margin: 0 },
  actionBtn: {
    padding: '8px 16px',
    background: 'rgba(255,255,255,0.04)',
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: 600,
    borderRadius: 9,
    textDecoration: 'none',
    border: '1px solid rgba(148,163,184,0.1)',
    transition: 'all 0.2s ease',
    whiteSpace: 'nowrap',
  },
};

export default RecruiterDashboard;

import React, { useEffect, useState, useContext } from 'react';
import StatCard from '../../components/StatCard';
import { Briefcase, FileText, BrainCircuit, Clock, ArrowRight, CheckCircle, Target, Zap } from 'lucide-react';
import Reveal from '../../components/animations/Reveal';
import TiltCard from '../../components/animations/TiltCard';
import { AuthContext } from '../../context/AuthContext';
import api from '../../services/api';

const ApplicantDashboard = () => {
  const { user } = useContext(AuthContext);
  const [stats, setStats] = useState({
    total_applications: 0, shortlisted: 0, interviews_scheduled: 0, hired: 0,
  });
  const [recentApps, setRecentApps] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/applicant/dashboard')
      .then(res => {
        setStats(res.data || {});
        setRecentApps(res.data?.recent_applications || []);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  };

  const STATUS_COLORS = {
    'Pending':             { color: '#94a3b8', bg: 'rgba(100,116,139,0.12)', border: 'rgba(100,116,139,0.2)' },
    'ATS Passed':          { color: '#60a5fa', bg: 'rgba(59,130,246,0.1)',   border: 'rgba(59,130,246,0.2)'  },
    'Shortlisted':         { color: '#4ade80', bg: 'rgba(34,197,94,0.1)',    border: 'rgba(34,197,94,0.2)'   },
    'Interview Scheduled': { color: '#a78bfa', bg: 'rgba(139,92,246,0.1)',   border: 'rgba(139,92,246,0.2)'  },
    'Rejected':            { color: '#f87171', bg: 'rgba(239,68,68,0.1)',    border: 'rgba(239,68,68,0.2)'   },
    'Selected':            { color: '#4ade80', bg: 'rgba(34,197,94,0.1)',    border: 'rgba(34,197,94,0.2)'   },
  };

  return (
    <div className="page-enter" style={S.page}>
      {/* Hero */}
      <div style={S.hero}>
        <div style={S.heroLeft}>
          <div style={S.greetingBadge}>
            <Clock size={12} />
            <span>{getGreeting()}</span>
          </div>
          <h1 style={S.heroTitle}>Welcome back, {user?.name?.split(' ')[0] || 'there'}</h1>
          <p style={S.heroSub}>Track your applications and prepare for your next opportunity.</p>
        </div>
        <div style={S.heroActions}>
          <a href="/applicant/jobs" style={S.btnPrimary}>
            Browse Jobs <ArrowRight size={15} />
          </a>
          <a href="/applicant/applications" style={S.btnSecondary}>
            My Applications
          </a>
        </div>
      </div>

      {loading ? (
        <div style={S.loadingBox}>
          <div style={S.spinner} />
          <p style={S.loadingText}>Loading your dashboard...</p>
        </div>
      ) : (
        <>
          {/* Stats */}
          <div style={S.statsGrid}>
            <Reveal delay={0}><TiltCard><StatCard title="Applications"      value={stats.total_applications || 0} icon={FileText}     color="#3b82f6" /></TiltCard></Reveal>
            <Reveal delay={100}><TiltCard><StatCard title="Shortlisted"       value={stats.shortlisted || 0}        icon={CheckCircle}  color="#22c55e" /></TiltCard></Reveal>
            <Reveal delay={200}><TiltCard><StatCard title="Interviews"        value={stats.interviews_scheduled || 0} icon={BrainCircuit} color="#8b5cf6" /></TiltCard></Reveal>
            <Reveal delay={300}><TiltCard><StatCard title="Offers / Hired"    value={stats.hired || 0}              icon={Target}       color="#f59e0b" trendUp={stats.hired > 0} /></TiltCard></Reveal>
          </div>

          {/* Quick links + recent activity */}
          <div style={S.contentGrid}>
            {/* Quick actions */}
            <div style={S.quickPanel}>
              <div style={S.panelHeader}>
                <span style={S.panelTitle}>Quick Actions</span>
              </div>
              <div style={S.quickList}>
                {[
                  { label: 'Browse New Jobs',        href: '/applicant/jobs',         icon: <Briefcase size={18} />,   color: '#3b82f6', desc: 'Discover opportunities matching your skills' },
                  { label: 'View My Applications',   href: '/applicant/applications', icon: <FileText size={18} />,    color: '#8b5cf6', desc: 'Track the status of your submissions'          },
                  { label: 'AI Interview Prep',      href: '/applicant/interviews',   icon: <BrainCircuit size={18} />, color: '#22c55e', desc: 'Practice with AI-powered interview sessions'   },
                  { label: 'Update Profile',         href: '/applicant/profile',      icon: <Zap size={18} />,          color: '#f59e0b', desc: 'Keep your profile and resume up to date'        },
                ].map((item, i) => (
                  <Reveal key={i} delay={400 + (i * 100)}>
                    <a href={item.href} className="hover:bg-white/5" style={S.quickItem}>
                      <div style={{ ...S.quickIcon, color: item.color, background: `${item.color}14` }}>
                        {item.icon}
                      </div>
                      <div>
                        <div style={S.quickLabel}>{item.label}</div>
                        <div style={S.quickDesc}>{item.desc}</div>
                      </div>
                      <ArrowRight size={14} style={{ color: '#334155', marginLeft: 'auto', flexShrink: 0 }} />
                    </a>
                  </Reveal>
                ))}
              </div>
            </div>

            {/* Recent applications */}
            <div style={S.recentPanel}>
              <div style={{ ...S.panelHeader, justifyContent: 'space-between' }}>
                <span style={S.panelTitle}>Recent Applications</span>
                <a href="/applicant/applications" style={S.seeAll}>View All</a>
              </div>
              <div style={S.recentList}>
                {recentApps.length === 0 ? (
                  <div style={S.emptyState}>
                    <FileText size={24} color="#374151" />
                    <p style={S.emptyText}>No applications yet</p>
                    <a href="/applicant/jobs" style={S.emptyLink}>Browse jobs to get started</a>
                  </div>
                ) : (
                  recentApps.map((app, i) => {
                    const s = STATUS_COLORS[app.status] || STATUS_COLORS['Pending'];
                    return (
                      <Reveal key={i} delay={400 + (i * 100)}>
                        <div className="hover:bg-white/5" style={S.recentItem}>
                          <div style={S.recentLeft}>
                            <div style={S.recentTitle}>{app.job_title || 'Unknown Job'}</div>
                            <div style={S.recentCompany}>{app.company || ''}</div>
                          </div>
                          <span style={{ ...S.statusBadge, color: s.color, background: s.bg, border: `1px solid ${s.border}` }}>
                            {app.status}
                          </span>
                        </div>
                      </Reveal>
                    );
                  })
                )}
              </div>
            </div>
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
    display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
    gap: 24, marginBottom: 28, flexWrap: 'wrap',
    padding: '28px 32px 24px',
    background: 'linear-gradient(135deg, rgba(59,130,246,0.05) 0%, rgba(139,92,246,0.03) 100%)',
    borderRadius: 20, border: '1px solid rgba(148,163,184,0.07)', marginTop: -4,
  },
  heroLeft: { flex: 1, minWidth: 260 },
  greetingBadge: {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '5px 12px', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.2)',
    borderRadius: 20, fontSize: 12, fontWeight: 500, color: '#60a5fa', marginBottom: 12,
  },
  heroTitle: { fontSize: 26, fontWeight: 700, color: '#e2e8f0', margin: '0 0 8px', letterSpacing: '-0.02em' },
  heroSub: { fontSize: 14, color: '#64748b', margin: 0, lineHeight: 1.5 },
  heroActions: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  btnPrimary: {
    display: 'inline-flex', alignItems: 'center', gap: 7,
    padding: '10px 18px', background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    color: '#fff', fontSize: 13.5, fontWeight: 600, borderRadius: 11,
    textDecoration: 'none', boxShadow: '0 4px 14px rgba(99,102,241,0.35)',
  },
  btnSecondary: {
    display: 'inline-flex', alignItems: 'center', padding: '10px 18px',
    background: 'rgba(255,255,255,0.04)', color: '#94a3b8',
    fontSize: 13.5, fontWeight: 600, borderRadius: 11,
    textDecoration: 'none', border: '1px solid rgba(148,163,184,0.12)',
  },
  loadingBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px 24px', gap: 16 },
  spinner: { width: 36, height: 36, border: '3px solid rgba(148,163,184,0.1)', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  loadingText: { fontSize: 13, color: '#475569', margin: 0 },
  statsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 16, marginBottom: 24 },
  contentGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 },
  quickPanel:  { background: '#1a2236', borderRadius: 16, border: '1px solid rgba(148,163,184,0.08)', overflow: 'hidden' },
  recentPanel: { background: '#1a2236', borderRadius: 16, border: '1px solid rgba(148,163,184,0.08)', overflow: 'hidden' },
  panelHeader: { display: 'flex', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid rgba(148,163,184,0.07)' },
  panelTitle:  { fontSize: 14, fontWeight: 600, color: '#e2e8f0' },
  seeAll: { fontSize: 12, fontWeight: 600, color: '#3b82f6', textDecoration: 'none' },
  quickList: { display: 'flex', flexDirection: 'column' },
  quickItem: {
    display: 'flex', alignItems: 'center', gap: 14, padding: '14px 20px',
    textDecoration: 'none', borderBottom: '1px solid rgba(148,163,184,0.05)',
    transition: 'background 0.12s ease',
  },
  quickIcon: { width: 40, height: 40, borderRadius: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  quickLabel: { fontSize: 13.5, fontWeight: 600, color: '#e2e8f0', marginBottom: 2 },
  quickDesc:  { fontSize: 11.5, color: '#64748b' },
  recentList: { display: 'flex', flexDirection: 'column' },
  recentItem: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    padding: '14px 20px', borderBottom: '1px solid rgba(148,163,184,0.05)',
  },
  recentLeft: { flex: 1, minWidth: 0 },
  recentTitle:   { fontSize: 13.5, fontWeight: 600, color: '#e2e8f0', marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  recentCompany: { fontSize: 11.5, color: '#64748b' },
  statusBadge: { display: 'inline-flex', alignItems: 'center', padding: '3px 9px', borderRadius: 20, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 },
  emptyState: { display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 24px', gap: 8 },
  emptyText: { fontSize: 13, color: '#475569', margin: 0 },
  emptyLink: { fontSize: 12, color: '#3b82f6', textDecoration: 'none', fontWeight: 600 },
};

export default ApplicantDashboard;

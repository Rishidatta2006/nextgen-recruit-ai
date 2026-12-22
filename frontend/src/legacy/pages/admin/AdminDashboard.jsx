import React, { useEffect, useState, useContext } from 'react';
import StatCard from '../../components/StatCard';
import ChartCard from '../../components/ChartCard';
import { Users, Briefcase, FileText, Award, Shield, ArrowRight, Activity, Clock } from 'lucide-react';
import Reveal from '../../components/animations/Reveal';
import TiltCard from '../../components/animations/TiltCard';
import { AuthContext } from '../../context/AuthContext';
import api from '../../services/api';

const AdminDashboard = () => {
  const { user } = useContext(AuthContext);
  const [stats, setStats] = useState({
    total_users: 0, total_applicants: 0, total_recruiters: 0,
    total_jobs: 0, total_applications: 0, total_interviews: 0, total_hires: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/analytics')
      .then(res => setStats(res.data.data || {}))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const userBreakdown = {
    labels: ['Applicants', 'Recruiters'],
    datasets: [{
      data: [stats.total_applicants, stats.total_recruiters],
      backgroundColor: ['#6366f1', '#22c55e'],
      borderWidth: 0,
      borderRadius: 4,
    }],
  };

  const pipelineData = {
    labels: ['Applications', 'Interviews', 'Hires'],
    datasets: [{
      label: 'Count',
      data: [stats.total_applications, stats.total_interviews, stats.total_hires],
      backgroundColor: ['#3b82f6', '#8b5cf6', '#22c55e'],
      borderWidth: 0,
      borderRadius: 6,
    }],
  };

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
          <div style={S.adminBadge}>
            <Shield size={12} />
            <span>Administrator</span>
          </div>
          <h1 style={S.heroTitle}>{getGreeting()}, Admin</h1>
          <p style={S.heroSub}>Platform-wide overview and management controls.</p>
        </div>
        <div style={S.heroActions}>
          <a href="/admin/recruiter-approvals" style={S.btnDanger}>
            Pending Approvals
            <ArrowRight size={15} />
          </a>
          <a href="/admin/analytics" style={S.btnSecondary}>
            View Analytics
          </a>
        </div>
      </div>

      {loading ? (
        <div style={S.loadingBox}>
          <div style={S.spinner} />
          <p style={S.loadingText}>Loading platform metrics...</p>
        </div>
      ) : (
        <>
          <div style={S.statsGrid}>
            <Reveal delay={0}><TiltCard><StatCard title="Total Users"   value={stats.total_users}        icon={Users}    color="#6366f1" /></TiltCard></Reveal>
            <Reveal delay={100}><TiltCard><StatCard title="Total Jobs"    value={stats.total_jobs}         icon={Briefcase} color="#3b82f6" /></TiltCard></Reveal>
            <Reveal delay={200}><TiltCard><StatCard title="Applications"  value={stats.total_applications} icon={FileText}  color="#8b5cf6" /></TiltCard></Reveal>
            <Reveal delay={300}><TiltCard><StatCard title="Total Hires"   value={stats.total_hires}        icon={Award}     trendUp={true} color="#22c55e" /></TiltCard></Reveal>
          </div>

          <div style={S.chartsGrid}>
            <Reveal delay={400}><ChartCard title="User Breakdown"  subtitle="Distribution by role"               type="doughnut" data={userBreakdown} /></Reveal>
            <Reveal delay={500}><ChartCard title="Hiring Pipeline" subtitle="Application to hire conversion"     type="bar"      data={pipelineData}  /></Reveal>
          </div>

          <div style={S.actionsSection}>
            <h3 style={S.sectionTitle}>Quick Actions</h3>
            <div style={S.actionsGrid}>
              {[
                { href: '/admin/recruiter-approvals', title: 'Recruiter Approvals', text: 'Review and approve new recruiter registrations', gradient: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', icon: <Users size={20} /> },
                { href: '/admin/job-approvals',       title: 'Job Approvals',       text: 'Moderate job postings before they go live',       gradient: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)', icon: <Briefcase size={20} /> },
                { href: '/admin/question-bank',       title: 'Question Bank',       text: 'Manage AI interview question pools',               gradient: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)', icon: <Activity size={20} /> },
              ].map((card, i) => (
                <Reveal key={i} delay={600 + (i * 100)}>
                  <TiltCard maxTilt={5}>
                    <a href={card.href} className="hover:bg-white/5" style={S.actionCard}>
                      <div style={{ ...S.actionIcon, background: card.gradient }}>
                        {React.cloneElement(card.icon, { color: '#fff' })}
                      </div>
                      <div style={S.actionContent}>
                        <h4 style={S.actionTitle}>{card.title}</h4>
                        <p style={S.actionText}>{card.text}</p>
                      </div>
                      <ArrowRight size={16} style={{ color: '#475569', flexShrink: 0 }} />
                    </a>
                  </TiltCard>
                </Reveal>
              ))}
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
    display: 'flex',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 24,
    marginBottom: 28,
    flexWrap: 'wrap',
    padding: '28px 32px 24px',
    background: 'linear-gradient(135deg, rgba(239,68,68,0.05) 0%, rgba(99,102,241,0.03) 100%)',
    borderRadius: 20,
    border: '1px solid rgba(148,163,184,0.07)',
    marginTop: -4,
  },
  heroLeft: { flex: 1, minWidth: 260 },
  adminBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    padding: '5px 12px',
    background: 'rgba(239,68,68,0.1)',
    border: '1px solid rgba(239,68,68,0.2)',
    borderRadius: 20,
    fontSize: 11,
    fontWeight: 700,
    color: '#f87171',
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
  },
  heroTitle: { fontSize: 26, fontWeight: 700, color: '#e2e8f0', margin: '0 0 8px', letterSpacing: '-0.02em' },
  heroSub: { fontSize: 14, color: '#64748b', margin: 0, lineHeight: 1.5 },
  heroActions: { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  btnDanger: {
    display: 'inline-flex', alignItems: 'center', gap: 7,
    padding: '10px 18px',
    background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
    color: '#fff', fontSize: 13.5, fontWeight: 600, borderRadius: 11,
    textDecoration: 'none',
    boxShadow: '0 4px 14px rgba(239,68,68,0.3)',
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
  statsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, marginBottom: 24 },
  chartsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 20, marginBottom: 28 },
  actionsSection: { marginTop: 4 },
  sectionTitle: { fontSize: 15, fontWeight: 600, color: '#e2e8f0', margin: '0 0 14px', letterSpacing: '-0.01em' },
  actionsGrid: { display: 'flex', flexDirection: 'column', gap: 10 },
  actionCard: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    padding: '16px 20px',
    background: '#1a2236',
    borderRadius: 14,
    border: '1px solid rgba(148,163,184,0.08)',
    textDecoration: 'none',
    transition: 'border-color 0.2s ease, background 0.2s ease',
  },
  actionIcon: {
    width: 46, height: 46, borderRadius: 12,
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  actionContent: { flex: 1, minWidth: 0 },
  actionTitle: { fontSize: 14, fontWeight: 600, color: '#e2e8f0', margin: '0 0 3px' },
  actionText: { fontSize: 12, color: '#64748b', margin: 0 },
};

export default AdminDashboard;

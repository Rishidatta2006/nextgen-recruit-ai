import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { AlertCircle, CheckCircle, Clock, Award, FileText, ExternalLink, Shield, Target, BrainCircuit } from 'lucide-react';

const STAGE_BADGE = {
  ATS:       { label: 'ATS Stage',       color: '#f87171', bg: 'rgba(248,113,113,0.1)', border: 'rgba(248,113,113,0.3)', icon: FileText },
  EXAM:      { label: 'Exam Stage',      color: '#fbbf24', bg: 'rgba(251,191,36,0.1)',  border: 'rgba(251,191,36,0.3)',  icon: Target },
  INTERVIEW: { label: 'Interview Stage', color: '#818cf8', bg: 'rgba(129,140,248,0.1)', border: 'rgba(129,140,248,0.3)', icon: BrainCircuit },
  RISK:      { label: 'Integrity Check', color: '#f97316', bg: 'rgba(249,115,22,0.1)',  border: 'rgba(249,115,22,0.3)',  icon: Shield },
  FINAL:     { label: 'Final Decision',  color: '#a855f7', bg: 'rgba(168,85,247,0.1)',  border: 'rgba(168,85,247,0.3)',  icon: Award },
};

const StatusBadge = ({ status }) => {
  const map = {
    'Pending': 'badge-neutral',
    'ATS Passed': 'badge-info',
    'Exam Taken': 'badge-purple',
    'Shortlisted': 'badge-success',
    'Selected': 'badge-success',
    'Rejected': 'badge-danger',
  };
  return (
    <span className={map[status] || 'badge-neutral'}>
      {status}
    </span>
  );
};

const ApplicationsPage = () => {
  const [applications, setApplications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);

  const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true' || localStorage.getItem('DEMO_MODE') === 'true';

  const forceAts = async (id) => {
    try {
      await api.post(`/test/force-ats-pass/${id}`);
      window.location.reload();
    } catch (e) {
      console.error(e);
      alert('Demo API failed. Is Demo Mode enabled on backend?');
    }
  };

  const forceExam = async (id) => {
    try {
      await api.post(`/test/force-exam-pass/${id}`);
      window.location.reload();
    } catch (e) { console.error(e); }
  };

  const createInterview = async (id) => {
    try {
      await api.post(`/test/create-interview/${id}`);
      window.location.reload();
    } catch (e) { console.error(e); }
  };

  useEffect(() => {
    api.get('/applicant/applications')
      .then(res => setApplications(res.data.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold text-text mb-1">My Applications</h1>
        <p className="text-muted text-sm">Track your application pipeline and exam results.</p>
      </div>

      {applications.length === 0 ? (
        <div className="card-dark hover-3d p-12 text-center text-muted">
          <Clock size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-semibold">No applications yet. Browse jobs to get started!</p>
        </div>
      ) : (
        <div className="card-dark hover-3d overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-black/20 border-b border-default">
                <th className="text-left px-6 py-4 font-semibold text-text uppercase text-xs tracking-wider">Job &amp; Company</th>
                <th className="text-left px-6 py-4 font-semibold text-text uppercase text-xs tracking-wider">ATS Score</th>
                <th className="text-left px-6 py-4 font-semibold text-text uppercase text-xs tracking-wider">Exam Score</th>
                <th className="text-left px-6 py-4 font-semibold text-text uppercase text-xs tracking-wider">Status</th>
                <th className="text-left px-6 py-4 font-semibold text-text uppercase text-xs tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {applications.map(app => {
                const stageCfg = app.rejection_stage ? STAGE_BADGE[app.rejection_stage] : null;
                const StageIcon = stageCfg?.icon;
                return (
                  <React.Fragment key={app.application_id}>
                    <tr className="hover:bg-white/5 transition-colors">
                      <td className="px-6 py-4">
                        <p className="font-semibold text-text">{app.job_title}</p>
                        <p className="text-xs text-muted mt-0.5">{app.company}</p>
                      </td>
                      <td className="px-6 py-4 font-medium text-text">
                        {app.ats_score ? `${Math.round(app.ats_score)}%` : <span className="text-muted">Pending...</span>}
                      </td>
                      <td className="px-6 py-4 font-medium text-text">
                        {app.exam_score !== null ? `${app.exam_score}%` : <span className="text-muted">-</span>}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1.5">
                          <StatusBadge status={app.status} />
                          {stageCfg && StageIcon && (
                            <span style={{
                              display: 'inline-flex', alignItems: 'center', gap: 5,
                              fontSize: 10, fontWeight: 700, padding: '3px 9px', borderRadius: 20,
                              color: stageCfg.color, background: stageCfg.bg, border: `1px solid ${stageCfg.border}`,
                              letterSpacing: '0.04em', width: 'fit-content',
                            }}>
                              <StageIcon size={9} />
                              {stageCfg.label}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        {/* AI-powered full feedback link */}
                        {app.has_rejection_feedback && (
                          <Link
                            to={`/applicant/feedback/${app.application_id}`}
                            style={{ color: '#818cf8', display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 600, marginBottom: 6 }}
                          >
                            <ExternalLink size={12} />
                            View Full Feedback
                          </Link>
                        )}
                        {/* Legacy inline reason fallback */}
                        {app.rejection_reason && !app.has_rejection_feedback && (
                          <button
                            className="text-xs font-medium text-red-400 hover:text-red-300 underline block mb-1"
                            onClick={() => setExpanded(expanded === app.application_id ? null : app.application_id)}
                          >
                            View Reason
                          </button>
                        )}
                        {app.status === 'ATS Passed' && (
                          <Link
                            to={`/applicant/exam/${app.application_id}`}
                            className="text-xs font-medium text-blue-400 hover:text-blue-300 underline block mt-1"
                          >
                            Start Exam
                          </Link>
                        )}

                        {isDemoMode && (
                          <div className="flex flex-col gap-1 mt-3 border-t border-default pt-2">
                            <span className="text-[10px] text-muted font-bold uppercase tracking-wider">Demo Tools</span>
                            <button onClick={() => forceAts(app.application_id)} className="text-xs bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 px-2 py-1 rounded font-medium text-left">⚡ Force ATS</button>
                            <button onClick={() => forceExam(app.application_id)} className="text-xs bg-purple-500/10 text-purple-400 hover:bg-purple-500/20 px-2 py-1 rounded font-medium text-left">⚡ Force Exam</button>
                            <button onClick={() => createInterview(app.application_id)} className="text-xs bg-green-500/10 text-green-400 hover:bg-green-500/20 px-2 py-1 rounded font-medium text-left">⚡ Create Interview</button>
                          </div>
                        )}
                      </td>
                    </tr>
                    {/* Legacy inline expansion row */}
                    {expanded === app.application_id && app.rejection_reason && !app.has_rejection_feedback && (
                      <tr className="bg-red-900/20 border-t border-red-900/30">
                        <td colSpan="5" className="px-6 py-4">
                          <div className="flex items-start gap-3 text-red-400 text-sm">
                            <AlertCircle size={18} className="shrink-0 mt-0.5" />
                            <div>
                              <p className="font-semibold mb-0.5">Rejection Reason</p>
                              <p className="opacity-90">{app.rejection_reason}</p>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ApplicationsPage;

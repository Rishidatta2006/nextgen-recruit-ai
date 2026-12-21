import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../../services/api';
import Modal from '../../components/Modal';
import { User, Calendar, X, Users } from 'lucide-react';

const STATUS_MAP = {
  'Pending':              { bg: 'rgba(100,116,139,0.12)', color: '#94a3b8', border: 'rgba(100,116,139,0.2)' },
  'ATS Passed':           { bg: 'rgba(59,130,246,0.1)',   color: '#60a5fa', border: 'rgba(59,130,246,0.2)'  },
  'Shortlisted':          { bg: 'rgba(34,197,94,0.1)',    color: '#4ade80', border: 'rgba(34,197,94,0.2)'   },
  'Interview Scheduled':  { bg: 'rgba(139,92,246,0.1)',   color: '#a78bfa', border: 'rgba(139,92,246,0.2)'  },
  'Rejected':             { bg: 'rgba(239,68,68,0.1)',    color: '#f87171', border: 'rgba(239,68,68,0.2)'   },
};

const StatusBadge = ({ status }) => {
  const s = STATUS_MAP[status] || STATUS_MAP['Pending'];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '3px 10px', borderRadius: 20,
      fontSize: 11.5, fontWeight: 600,
      background: s.bg, color: s.color,
      border: `1px solid ${s.border}`,
    }}>
      {status}
    </span>
  );
};

const ApplicantsPage = () => {
  const { search } = useLocation();
  const jobId = new URLSearchParams(search).get('job_id');
  const [applicants, setApplicants] = useState([]);
  const [jobTitle, setJobTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [scheduleModal, setScheduleModal] = useState(false);
  const [profileModal, setProfileModal] = useState(false);
  const [selected, setSelected] = useState(null);
  const [scheduleData, setScheduleData] = useState({ date: '', time: '' });
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    if (!jobId) { setLoading(false); return; }
    api.get(`/recruiter/applicants/${jobId}`)
      .then(res => {
        const d = res.data.data;
        setApplicants(d.applicants || []);
        setJobTitle(d.job_title || '');
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [jobId]);

  const handleReject = async (app) => {
    if (!window.confirm(`Reject ${app.applicant_name}?`)) return;
    try {
      await api.post(`/recruiter/decision/${app.application_id}`, { decision: 'reject' });
      showToast(`${app.applicant_name} rejected`);
      setApplicants(prev => prev.map(a => a.application_id === app.application_id ? { ...a, status: 'Rejected' } : a));
    } catch (err) { showToast(err.response?.data?.detail || 'Failed', 'error'); }
  };

  const handleSchedule = async () => {
    const scheduledTime = `${scheduleData.date} ${scheduleData.time}`;
    try {
      await api.post(`/interview/schedule/${selected.application_id}`, { scheduled_time: scheduledTime });
      showToast('Interview scheduled!');
      setScheduleModal(false);
      setApplicants(prev => prev.map(a => a.application_id === selected.application_id ? { ...a, status: 'Interview Scheduled' } : a));
    } catch (err) { showToast(err.response?.data?.detail || 'Failed to schedule', 'error'); }
  };

  if (loading) return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '80px 24px' }}>
      <div style={S.spinner} />
    </div>
  );

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.pageTitle}>
            Applicants{jobTitle && <span style={S.jobTitleSpan}> — {jobTitle}</span>}
          </h1>
          <p style={S.pageSub}>Review applications, shortlist candidates, and schedule interviews.</p>
        </div>
        {applicants.length > 0 && (
          <div style={S.countBadge}>
            <Users size={13} />
            <span>{applicants.length} applicants</span>
          </div>
        )}
      </div>

      {toast && (
        <div style={toast.type === 'success' ? S.toastSuccess : S.toastError}>
          {toast.msg}
          <button onClick={() => setToast(null)} style={S.toastClose}><X size={14} /></button>
        </div>
      )}

      {!jobId ? (
        <div style={S.emptyState}>
          <div style={S.emptyIcon}><Users size={28} color="#475569" /></div>
          <p style={S.emptyTitle}>No job selected</p>
          <p style={S.emptySub}>Select a job from your Jobs list to view its applicants.</p>
        </div>
      ) : (
        <div style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                {['Applicant', 'ATS', 'Exam', 'Status', 'Actions'].map((h, i) => (
                  <th key={i} style={{ ...S.th, ...(i === 4 ? { textAlign: 'right' } : {}) }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {applicants.length === 0 && (
                <tr><td colSpan={5} style={S.emptyCell}>No applicants yet.</td></tr>
              )}
              {applicants.map(app => (
                <tr key={app.application_id} style={S.tr}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.02)'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
                >
                  <td style={S.tdFirst}>
                    <div style={S.applicantName}>{app.applicant_name}</div>
                    <div style={S.applicantEmail}>{app.email}</div>
                  </td>
                  <td style={S.td}>
                    <span style={S.scoreVal}>{app.ats !== null ? `${Math.round(app.ats)}%` : '—'}</span>
                  </td>
                  <td style={S.td}>
                    <span style={S.scoreVal}>{app.exam !== null ? `${app.exam}%` : '—'}</span>
                  </td>
                  <td style={S.td}><StatusBadge status={app.status} /></td>
                  <td style={{ ...S.td, textAlign: 'right' }}>
                    <div style={S.actionsCell}>
                      <button
                        onClick={() => { setSelected(app); setProfileModal(true); }}
                        style={S.iconBtn}
                        title="View Profile"
                      >
                        <User size={16} color="#60a5fa" />
                      </button>
                      {app.status === 'Shortlisted' && (
                        <button
                          onClick={() => { setSelected(app); setScheduleModal(true); }}
                          style={S.iconBtn}
                          title="Schedule Interview"
                        >
                          <Calendar size={16} color="#4ade80" />
                        </button>
                      )}
                      {app.status !== 'Rejected' && app.status !== 'Interview Scheduled' && (
                        <button onClick={() => handleReject(app)} style={S.rejectBtn}>
                          Reject
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Profile modal */}
      <Modal isOpen={profileModal} onClose={() => setProfileModal(false)} title="Applicant Profile">
        <div style={{ textAlign: 'center' }}>
          <div style={S.profileAvatar}>
            <span style={{ fontSize: 28, fontWeight: 700, color: '#60a5fa' }}>
              {(selected?.applicant_name || '?')[0].toUpperCase()}
            </span>
          </div>
          <h3 style={{ fontSize: 18, fontWeight: 700, color: '#e2e8f0', margin: '14px 0 4px' }}>
            {selected?.applicant_name}
          </h3>
          <p style={{ fontSize: 13, color: '#64748b', margin: '0 0 20px' }}>{selected?.email}</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {[
              { label: 'ATS Score', value: selected?.ats !== null ? `${Math.round(selected?.ats)}%` : 'N/A', color: '#60a5fa' },
              { label: 'Exam Score', value: selected?.exam !== null ? `${selected?.exam}%` : 'N/A', color: '#a78bfa' },
            ].map((item, i) => (
              <div key={i} style={S.scoreCard}>
                <p style={{ fontSize: 11, color: '#64748b', margin: '0 0 6px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{item.label}</p>
                <p style={{ fontSize: 24, fontWeight: 700, color: item.color, margin: 0 }}>{item.value}</p>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Schedule modal */}
      <Modal
        isOpen={scheduleModal}
        onClose={() => setScheduleModal(false)}
        title={`Schedule Interview: ${selected?.applicant_name}`}
        footer={
          <>
            <button onClick={() => setScheduleModal(false)} style={S.modalBtnCancel}>Cancel</button>
            <button onClick={handleSchedule} style={S.modalBtnConfirm}>Confirm</button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {[
            { label: 'Date', type: 'date', key: 'date' },
            { label: 'Time', type: 'time', key: 'time' },
          ].map(f => (
            <div key={f.key}>
              <label style={S.formLabel}>{f.label}</label>
              <input
                type={f.type}
                style={S.formInput}
                value={scheduleData[f.key]}
                onChange={e => setScheduleData({ ...scheduleData, [f.key]: e.target.value })}
              />
            </div>
          ))}
        </div>
      </Modal>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
};

const S = {
  page: { maxWidth: 1100, margin: '0 auto' },
  pageHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 12 },
  pageTitle: { fontSize: 22, fontWeight: 700, color: '#e2e8f0', margin: '0 0 5px', letterSpacing: '-0.02em' },
  jobTitleSpan: { color: '#64748b', fontWeight: 500 },
  pageSub: { fontSize: 13, color: '#64748b', margin: 0 },
  countBadge: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.2)', borderRadius: 20, fontSize: 12, fontWeight: 600, color: '#60a5fa' },
  toastSuccess: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(34,197,94,0.2)', background: 'rgba(34,197,94,0.08)', color: '#4ade80', fontSize: 13, fontWeight: 500, marginBottom: 16 },
  toastError:   { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(239,68,68,0.2)',  background: 'rgba(239,68,68,0.08)',  color: '#f87171', fontSize: 13, fontWeight: 500, marginBottom: 16 },
  toastClose: { background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex', alignItems: 'center', padding: 0 },
  spinner: { width: 32, height: 32, border: '3px solid rgba(148,163,184,0.1)', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  emptyState: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '64px 24px', background: '#1a2236', borderRadius: 16, border: '1px solid rgba(148,163,184,0.08)', textAlign: 'center' },
  emptyIcon: { width: 60, height: 60, borderRadius: 16, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(148,163,184,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 15, fontWeight: 600, color: '#475569', margin: '0 0 4px' },
  emptySub:   { fontSize: 13, color: '#374151', margin: 0 },
  emptyCell:  { padding: '52px 24px', textAlign: 'center', color: '#475569', fontSize: 13 },
  tableWrap: { background: '#1a2236', borderRadius: 16, border: '1px solid rgba(148,163,184,0.08)', overflow: 'hidden' },
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0 },
  th: { padding: '12px 20px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.07em', background: 'rgba(0,0,0,0.2)', borderBottom: '1px solid rgba(148,163,184,0.08)', whiteSpace: 'nowrap' },
  tr: { transition: 'background 0.12s ease' },
  td:      { padding: '14px 20px', fontSize: 13.5, color: '#94a3b8', borderBottom: '1px solid rgba(148,163,184,0.05)', verticalAlign: 'middle' },
  tdFirst: { padding: '14px 20px', borderBottom: '1px solid rgba(148,163,184,0.05)', verticalAlign: 'middle' },
  applicantName:  { fontSize: 13.5, fontWeight: 600, color: '#e2e8f0', marginBottom: 2 },
  applicantEmail: { fontSize: 11.5, color: '#64748b' },
  scoreVal: { fontSize: 13.5, fontWeight: 600, color: '#e2e8f0' },
  actionsCell: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  iconBtn: { width: 32, height: 32, borderRadius: 8, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(148,163,184,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'all 0.15s ease' },
  rejectBtn: { padding: '5px 10px', background: 'rgba(239,68,68,0.08)', color: '#f87171', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 8, fontSize: 11.5, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s ease' },
  profileAvatar: { width: 72, height: 72, borderRadius: '50%', background: 'rgba(59,130,246,0.1)', border: '2px solid rgba(99,102,241,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto' },
  scoreCard: { padding: '16px', background: 'rgba(0,0,0,0.2)', borderRadius: 12, border: '1px solid rgba(148,163,184,0.08)', textAlign: 'center' },
  formLabel: { display: 'block', fontSize: 12.5, fontWeight: 600, color: '#94a3b8', marginBottom: 7 },
  formInput: { width: '100%', padding: '10px 14px', background: 'rgba(0,0,0,0.2)', border: '1px solid rgba(148,163,184,0.12)', borderRadius: 10, fontSize: 13.5, color: '#e2e8f0', outline: 'none', fontFamily: 'inherit' },
  modalBtnCancel: { padding: '9px 18px', background: 'rgba(255,255,255,0.04)', color: '#94a3b8', border: '1px solid rgba(148,163,184,0.12)', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' },
  modalBtnConfirm: { padding: '9px 18px', background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 12px rgba(99,102,241,0.3)' },
};

export default ApplicantsPage;

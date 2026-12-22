import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Check, X, Users } from 'lucide-react';

const RecruiterApprovals = () => {
  const [pending, setPending] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    api.get('/admin/pending-recruiters')
      .then(res => setPending(res.data.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const handleApprove = async (r) => {
    try {
      await api.put(`/admin/approve-recruiter/${r.recruiter_id}`);
      showToast(`${r.company} approved`);
      setPending(prev => prev.filter(p => p.recruiter_id !== r.recruiter_id));
    } catch { showToast('Failed', 'error'); }
  };

  const handleReject = async (r) => {
    if (!window.confirm(`Reject ${r.company}?`)) return;
    try {
      await api.put(`/admin/reject-recruiter/${r.recruiter_id}`);
      showToast(`${r.company} rejected`);
      setPending(prev => prev.filter(p => p.recruiter_id !== r.recruiter_id));
    } catch { showToast('Failed', 'error'); }
  };

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <div>
          <h1 style={S.pageTitle}>Recruiter Approvals</h1>
          <p style={S.pageSub}>Review and approve new company registrations.</p>
        </div>
        <div style={S.countBadge}>
          <Users size={14} />
          <span>{pending.length} pending</span>
        </div>
      </div>

      {toast && (
        <div style={toast.type === 'success' ? S.toastSuccess : S.toastError}>
          {toast.msg}
        </div>
      )}

      {loading ? (
        <div style={S.loadingBox}>
          <div style={S.spinner} />
        </div>
      ) : (
        <div className="hover-3d" style={S.tableWrap}>
          <table style={S.table}>
            <thead>
              <tr>
                {['Recruiter', 'Company', 'Email', 'Size', 'Actions'].map((h, i) => (
                  <th key={i} style={{ ...S.th, ...(i === 4 ? { textAlign: 'right' } : {}) }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pending.length === 0 && (
                <tr>
                  <td colSpan={5} style={S.emptyCell}>No pending approvals.</td>
                </tr>
              )}
              {pending.map(r => (
                <tr key={r.recruiter_id} style={S.tr}>
                  <td style={S.tdFirst}>{r.name}</td>
                  <td style={{ ...S.td, color: '#60a5fa', fontWeight: 600 }}>{r.company}</td>
                  <td style={S.td}>{r.email}</td>
                  <td style={S.td}>{r.company_size || '—'}</td>
                  <td style={{ ...S.td, textAlign: 'right' }}>
                    <div style={S.actionsCell}>
                      <button onClick={() => handleApprove(r)} style={S.btnApprove}>
                        <Check size={14} /> Approve
                      </button>
                      <button onClick={() => handleReject(r)} style={S.btnReject}>
                        <X size={14} /> Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
};

const S = {
  page: { maxWidth: 1100, margin: '0 auto' },
  pageHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 24, flexWrap: 'wrap', gap: 12 },
  pageTitle: { fontSize: 22, fontWeight: 700, color: '#e2e8f0', margin: '0 0 5px', letterSpacing: '-0.02em' },
  pageSub:   { fontSize: 13, color: '#64748b', margin: 0 },
  countBadge: {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '6px 12px',
    background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.2)',
    borderRadius: 20, fontSize: 12, fontWeight: 600, color: '#818cf8',
  },
  toastSuccess: {
    padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(34,197,94,0.2)',
    background: 'rgba(34,197,94,0.08)', color: '#4ade80', fontSize: 13, fontWeight: 500, marginBottom: 16,
  },
  toastError: {
    padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(239,68,68,0.2)',
    background: 'rgba(239,68,68,0.08)', color: '#f87171', fontSize: 13, fontWeight: 500, marginBottom: 16,
  },
  loadingBox: { display: 'flex', justifyContent: 'center', padding: '64px 24px' },
  spinner: { width: 32, height: 32, border: '3px solid rgba(148,163,184,0.1)', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  tableWrap: { background: '#1a2236', borderRadius: 16, border: '1px solid rgba(148,163,184,0.08)', overflow: 'hidden' },
  table: { width: '100%', borderCollapse: 'separate', borderSpacing: 0 },
  th: {
    padding: '12px 20px', textAlign: 'left',
    fontSize: 11, fontWeight: 700, color: '#475569',
    textTransform: 'uppercase', letterSpacing: '0.07em',
    background: 'rgba(0,0,0,0.2)', borderBottom: '1px solid rgba(148,163,184,0.08)',
    whiteSpace: 'nowrap',
  },
  tr: { transition: 'background 0.12s ease' },
  td:      { padding: '14px 20px', fontSize: 13.5, color: '#94a3b8', borderBottom: '1px solid rgba(148,163,184,0.05)', verticalAlign: 'middle', whiteSpace: 'nowrap' },
  tdFirst: { padding: '14px 20px', fontSize: 13.5, color: '#e2e8f0', fontWeight: 500, borderBottom: '1px solid rgba(148,163,184,0.05)', verticalAlign: 'middle' },
  emptyCell: { padding: '52px 24px', textAlign: 'center', color: '#475569', fontSize: 13 },
  actionsCell: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  btnApprove: {
    display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 12px',
    background: 'rgba(34,197,94,0.1)', color: '#4ade80',
    border: '1px solid rgba(34,197,94,0.2)', borderRadius: 8,
    fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s ease',
  },
  btnReject: {
    display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 12px',
    background: 'rgba(239,68,68,0.1)', color: '#f87171',
    border: '1px solid rgba(239,68,68,0.2)', borderRadius: 8,
    fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s ease',
  },
};

export default RecruiterApprovals;

import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Briefcase, Send, X } from 'lucide-react';
import api from '../../services/api';

const PostJob = () => {
  const [formData, setFormData] = useState({
    title: '', description: '', skills: '', skillLevel: 'Intermediate',
    experience: '', salary: '', location: '', type: 'Full-time', lastDate: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const navigate = useNavigate();

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/jobs/', {
        title: formData.title, description: formData.description,
        required_skills: formData.skills, required_skill_level: formData.skillLevel,
        experience_required: formData.experience, salary: formData.salary,
        location: formData.location, job_type: formData.type,
        last_date: formData.lastDate || null,
      });
      showToast('Job posted! Awaiting admin approval.');
      setTimeout(() => navigate('/recruiter/jobs'), 1500);
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to post job', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  return (
    <div style={S.page}>
      <div style={S.pageHeader}>
        <h1 style={S.pageTitle}>Post a New Job</h1>
        <p style={S.pageSub}>Create a job listing to find the best candidates.</p>
      </div>

      {toast && (
        <div style={toast.type === 'success' ? S.toastSuccess : S.toastError}>
          {toast.msg}
          <button onClick={() => setToast(null)} style={S.toastClose}><X size={15} /></button>
        </div>
      )}

      <div style={S.card}>
        {/* Card header */}
        <div style={S.cardHeader}>
          <div style={S.cardIcon}>
            <Briefcase size={18} color="#60a5fa" />
          </div>
          <h2 style={S.cardTitle}>Job Details</h2>
        </div>

        <form onSubmit={handleSubmit} style={S.form}>
          <div style={S.grid2}>
            {/* Job title — full width */}
            <div style={S.fieldFull}>
              <label style={S.label}>Job Title</label>
              <input
                type="text" name="title" required
                placeholder="e.g., Senior React Developer"
                style={S.input}
                value={formData.title} onChange={handleChange}
              />
            </div>

            {/* Description — full width */}
            <div style={S.fieldFull}>
              <label style={S.label}>Job Description</label>
              <textarea
                name="description" required rows={5}
                placeholder="Describe the responsibilities and requirements..."
                style={{ ...S.input, resize: 'none' }}
                value={formData.description} onChange={handleChange}
              />
            </div>

            {/* Skills — full width */}
            <div style={S.fieldFull}>
              <label style={S.label}>Required Skills <span style={S.labelHint}>(comma separated)</span></label>
              <input
                type="text" name="skills" required
                placeholder="e.g., React, Node.js, TypeScript"
                style={S.input}
                value={formData.skills} onChange={handleChange}
              />
            </div>

            {/* Skill level — full width */}
            <div style={S.fieldFull}>
              <label style={S.label}>Required Skill Level</label>
              <select name="skillLevel" required style={S.select} value={formData.skillLevel} onChange={handleChange}>
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced (Expert)</option>
              </select>
            </div>

            {/* Experience */}
            <div style={S.field}>
              <label style={S.label}>Experience Required</label>
              <select name="experience" required style={S.select} value={formData.experience} onChange={handleChange}>
                <option value="">Select experience...</option>
                <option value="Fresher">0-1 Years (Fresher)</option>
                <option value="1-3 Years">1-3 Years</option>
                <option value="3-5 Years">3-5 Years</option>
                <option value="5+ Years">5+ Years</option>
              </select>
            </div>

            {/* Salary */}
            <div style={S.field}>
              <label style={S.label}>Salary Range</label>
              <input
                type="text" name="salary"
                placeholder="e.g., $80k – $120k"
                style={S.input}
                value={formData.salary} onChange={handleChange}
              />
            </div>

            {/* Location */}
            <div style={S.field}>
              <label style={S.label}>Location</label>
              <input
                type="text" name="location" required
                placeholder="e.g., Remote, San Francisco, CA"
                style={S.input}
                value={formData.location} onChange={handleChange}
              />
            </div>

            {/* Job type */}
            <div style={S.field}>
              <label style={S.label}>Job Type</label>
              <select name="type" required style={S.select} value={formData.type} onChange={handleChange}>
                <option value="Full-time">Full-time</option>
                <option value="Part-time">Part-time</option>
                <option value="Contract">Contract</option>
                <option value="Internship">Internship</option>
              </select>
            </div>

            {/* Last date — full width */}
            <div style={S.fieldFull}>
              <label style={S.label}>Last Date to Apply</label>
              <input
                type="date" name="lastDate" required
                style={{ ...S.input, maxWidth: 260 }}
                value={formData.lastDate} onChange={handleChange}
              />
            </div>
          </div>

          {/* Footer */}
          <div style={S.formFooter}>
            <button
              type="button"
              onClick={() => navigate('/recruiter/jobs')}
              style={S.btnCancel}
            >
              Cancel
            </button>
            <button type="submit" style={S.btnSubmit} disabled={submitting}>
              {submitting ? (
                <>
                  <div style={S.miniSpinner} />
                  Posting...
                </>
              ) : (
                <>
                  <Send size={16} />
                  Post Job
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        input[type=date]::-webkit-calendar-picker-indicator { filter: invert(0.7); cursor: pointer; }
      `}</style>
    </div>
  );
};

const inputBase = {
  width: '100%', padding: '10px 14px',
  background: 'rgba(0,0,0,0.2)',
  border: '1px solid rgba(148,163,184,0.12)',
  borderRadius: 10, fontSize: 13.5, color: '#e2e8f0',
  outline: 'none', transition: 'border-color 0.15s, box-shadow 0.15s',
  fontFamily: 'inherit',
};

const S = {
  page: { maxWidth: 860, margin: '0 auto' },
  pageHeader: { marginBottom: 24 },
  pageTitle: { fontSize: 22, fontWeight: 700, color: '#e2e8f0', margin: '0 0 5px', letterSpacing: '-0.02em' },
  pageSub: { fontSize: 13, color: '#64748b', margin: 0 },
  toastSuccess: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(34,197,94,0.2)', background: 'rgba(34,197,94,0.08)', color: '#4ade80', fontSize: 13, fontWeight: 500, marginBottom: 16 },
  toastError:   { display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderRadius: 12, border: '1px solid rgba(239,68,68,0.2)',  background: 'rgba(239,68,68,0.08)',  color: '#f87171', fontSize: 13, fontWeight: 500, marginBottom: 16 },
  toastClose: { background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex', alignItems: 'center', padding: 0 },
  card: { background: '#1a2236', borderRadius: 18, border: '1px solid rgba(148,163,184,0.08)', overflow: 'hidden' },
  cardHeader: { display: 'flex', alignItems: 'center', gap: 12, padding: '18px 26px', borderBottom: '1px solid rgba(148,163,184,0.07)' },
  cardIcon: { width: 36, height: 36, borderRadius: 9, background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  cardTitle: { fontSize: 15, fontWeight: 600, color: '#e2e8f0', margin: 0 },
  form: { padding: '26px' },
  grid2: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 },
  field:     { display: 'flex', flexDirection: 'column', gap: 7 },
  fieldFull: { display: 'flex', flexDirection: 'column', gap: 7, gridColumn: '1 / -1' },
  label: { fontSize: 12.5, fontWeight: 600, color: '#94a3b8', letterSpacing: '0.01em' },
  labelHint: { fontSize: 11, fontWeight: 400, color: '#475569' },
  input: { ...inputBase },
  select: { ...inputBase, cursor: 'pointer', WebkitAppearance: 'none', appearance: 'none',
    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
    backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center', paddingRight: 36,
  },
  formFooter: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, paddingTop: 24, marginTop: 8, borderTop: '1px solid rgba(148,163,184,0.07)' },
  btnCancel: {
    padding: '10px 20px', background: 'rgba(255,255,255,0.04)', color: '#94a3b8',
    border: '1px solid rgba(148,163,184,0.12)', borderRadius: 10,
    fontSize: 13.5, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s ease',
  },
  btnSubmit: {
    display: 'inline-flex', alignItems: 'center', gap: 7,
    padding: '10px 22px',
    background: 'linear-gradient(135deg, #3b82f6 0%, #6366f1 100%)',
    color: '#fff', fontSize: 13.5, fontWeight: 600, borderRadius: 10,
    border: 'none', cursor: 'pointer',
    boxShadow: '0 4px 14px rgba(99,102,241,0.3)',
    transition: 'all 0.2s ease',
  },
  miniSpinner: { width: 14, height: 14, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.7s linear infinite' },
};

export default PostJob;

import React, { useEffect, useState } from 'react';
import { MapPin, Briefcase, Clock, Search, X, DollarSign, Filter, Building2, Sparkles, CheckCircle, Bookmark } from 'lucide-react';
import api from '../../services/api';

const JobsPage = () => {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [applyingId, setApplyingId] = useState(null);
  const [toast, setToast] = useState(null);
  const [filters, setFilters] = useState({ skill: '', location: '', job_type: '' });
  const [showFilters, setShowFilters] = useState(false);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchJobs = () => {
    setLoading(true);
    const params = {};
    if (filters.skill) params.skill = filters.skill;
    if (filters.location) params.location = filters.location;
    if (filters.job_type) params.job_type = filters.job_type;

    api.get('/jobs/approved', { params })
      .then(res => setJobs(res.data.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchJobs(); }, []);

  const handleApply = async (jobId) => {
    setApplyingId(jobId);
    try {
      const res = await api.post(`/applicant/apply/${jobId}`);
      showToast(res.data.message || 'Application submitted! ATS evaluation started.');
      setJobs(prev => prev.map(j => j.job_id === jobId ? { ...j, applied: true } : j));
    } catch (err) {
      showToast(err.response?.data?.detail || 'Failed to apply', 'error');
    } finally {
      setApplyingId(null);
    }
  };

  const clearFilters = () => {
    setFilters({ skill: '', location: '', job_type: '' });
  };

  const hasActiveFilters = filters.skill || filters.location || filters.job_type;

  return (
    <div style={styles.page}>
      {/* Header */}
      <div style={styles.header}>
        <div style={styles.headerContent}>
          <h1 className="page-title">Browse Jobs</h1>
          <p className="page-subtitle">Find your next opportunity from {jobs.length} available positions</p>
        </div>
        <div style={styles.headerStats}>
          <div style={styles.statBadge}>
            <Sparkles size={14} />
            <span>{jobs.length} Jobs Available</span>
          </div>
        </div>
      </div>

      {/* Toast notification */}
      {toast && (
        <div className={`toast-${toast.type} mb-6 flex items-center gap-3`}>
          <CheckCircle size={18} />
          <span>{toast.msg}</span>
          <button onClick={() => setToast(null)} style={styles.toastClose}>
            <X size={16} />
          </button>
        </div>
      )}

      {/* Search and Filters */}
      <div className="card-dark p-5 mb-6">
        <div style={styles.searchRow}>
          <div style={styles.searchInputWrapper}>
            <Search size={18} style={styles.searchIcon} />
            <input
              type="text"
              placeholder="Search by skill (e.g., React, Python, AWS)"
              className="input-dark"
              value={filters.skill}
              onChange={e => setFilters({ ...filters, skill: e.target.value })}
              onKeyDown={e => e.key === 'Enter' && fetchJobs()}
            />
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            style={{
              ...styles.filterToggle,
              background: showFilters ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.05)',
              borderColor: showFilters ? 'rgba(99, 102, 241, 0.3)' : 'rgba(148, 163, 184, 0.15)',
              color: showFilters ? '#818cf8' : '#94a3b8',
            }}
          >
            <Filter size={18} />
            <span>Filters</span>
            {hasActiveFilters && <span style={styles.filterBadge}>{Object.values(filters).filter(Boolean).length}</span>}
          </button>
          <button onClick={fetchJobs} className="btn-primary">
            <Search size={18} />
            <span>Search</span>
          </button>
        </div>

        {showFilters && (
          <div style={styles.filterPanel}>
            <div style={styles.filterGroup}>
              <label style={styles.filterLabel}>
                <MapPin size={14} />
                Location
              </label>
              <input
                type="text"
                placeholder="e.g., Remote, Mumbai, NYC"
                className="input-dark"
                value={filters.location}
                onChange={e => setFilters({ ...filters, location: e.target.value })}
              />
            </div>
            <div style={styles.filterGroup}>
              <label style={styles.filterLabel}>
                <Briefcase size={14} />
                Job Type
              </label>
              <select
                className="select-dark"
                value={filters.job_type}
                onChange={e => setFilters({ ...filters, job_type: e.target.value })}
              >
                <option value="">All Types</option>
                <option value="Full-time">Full-time</option>
                <option value="Part-time">Part-time</option>
                <option value="Contract">Contract</option>
                <option value="Internship">Internship</option>
              </select>
            </div>
            {hasActiveFilters && (
              <button onClick={clearFilters} className="btn-danger ml-2" style={{ height: 42, alignSelf: 'flex-end', marginBottom: 1 }}>
                <X size={16} />
                Clear Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Job listings */}
      {loading ? (
        <div style={styles.loadingContainer}>
          <div style={styles.spinner} />
          <p style={styles.loadingText}>Finding the best jobs for you...</p>
        </div>
      ) : jobs.length === 0 ? (
        <div className="card-dark p-12 text-center" style={styles.emptyState}>
          <div style={styles.emptyIcon}>
            <Briefcase size={36} />
          </div>
          <h3 className="text-xl font-bold mb-2">No jobs found</h3>
          <p className="text-muted mb-6">Try adjusting your filters or check back later for new opportunities.</p>
          {hasActiveFilters && (
            <button onClick={clearFilters} className="btn-secondary">
              Clear all filters
            </button>
          )}
        </div>
      ) : (
        <div style={styles.jobsGrid}>
          {jobs.map(job => (
            <div key={job.job_id} className="card-dark hover-3d" style={styles.jobCard}>
              {/* Card header */}
              <div style={styles.cardHeader}>
                <div style={styles.companyLogo}>
                  <Building2 size={20} />
                </div>
                <div style={styles.cardHeaderContent}>
                  <h3 style={styles.jobTitle}>{job.title}</h3>
                  <p style={styles.companyName}>{job.company}</p>
                </div>
                <button style={styles.bookmarkButton}>
                  <Bookmark size={18} />
                </button>
              </div>

              {/* Tags */}
              <div style={styles.tagRow}>
                {job.location && (
                  <span style={styles.tag}>
                    <MapPin size={12} />
                    {job.location}
                  </span>
                )}
                {job.job_type && (
                  <span style={styles.tag}>
                    <Briefcase size={12} />
                    {job.job_type}
                  </span>
                )}
                {job.experience_required && (
                  <span style={styles.tag}>
                    <Clock size={12} />
                    {job.experience_required}
                  </span>
                )}
              </div>

              {/* Skills */}
              {job.required_skills && (
                <div style={styles.skillsRow}>
                  {job.required_skills.split(',').slice(0, 4).map((skill, i) => (
                    <span key={i} className="badge-info">{skill.trim()}</span>
                  ))}
                  {job.required_skills.split(',').length > 4 && (
                    <span className="badge-neutral">+{job.required_skills.split(',').length - 4}</span>
                  )}
                </div>
              )}

              {/* Footer */}
              <div style={styles.cardFooter}>
                {job.salary ? (
                  <div style={styles.salary}>
                    <DollarSign size={14} />
                    <span>{job.salary}</span>
                  </div>
                ) : <div />}
                <button
                  onClick={() => handleApply(job.job_id)}
                  disabled={applyingId === job.job_id || job.applied}
                  className={`btn-${job.applied ? 'success' : 'primary'}`}
                  style={{ opacity: applyingId === job.job_id ? 0.7 : 1 }}
                >
                  {job.applied ? (
                    <>
                      <CheckCircle size={16} />
                      Applied
                    </>
                  ) : applyingId === job.job_id ? (
                    <>
                      <div style={styles.buttonSpinner} />
                      Applying...
                    </>
                  ) : (
                    'Apply Now'
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

const styles = {
  page: { maxWidth: 1200, margin: '0 auto' },
  header: { display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 24, marginBottom: 28, flexWrap: 'wrap' },
  headerContent: { flex: 1 },
  headerStats: { display: 'flex', gap: 12 },
  statBadge: { display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', background: 'rgba(99, 102, 241, 0.1)', borderRadius: 20, fontSize: 13, fontWeight: 600, color: '#818cf8' },
  toastClose: { marginLeft: 'auto', background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.6 },
  searchRow: { display: 'flex', gap: 12, flexWrap: 'wrap' },
  searchInputWrapper: { flex: 1, minWidth: 260, position: 'relative' },
  searchIcon: { position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' },
  filterToggle: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', border: '1px solid', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' },
  filterBadge: { width: 22, height: 22, borderRadius: '50%', background: '#6366f1', color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  filterPanel: { display: 'flex', gap: 16, marginTop: 16, paddingTop: 16, borderTop: '1px solid rgba(148, 163, 184, 0.1)', flexWrap: 'wrap', alignItems: 'flex-end' },
  filterGroup: { flex: 1, minWidth: 180 },
  filterLabel: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: '#94a3b8', marginBottom: 8 },
  loadingContainer: { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '80px 24px', gap: 16 },
  spinner: { width: 40, height: 40, border: '3px solid rgba(255, 255, 255, 0.1)', borderTopColor: '#6366f1', borderRadius: '50%', animation: 'spin 0.8s linear infinite' },
  loadingText: { fontSize: 14, color: '#94a3b8', margin: 0 },
  emptyState: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '80px 24px' },
  emptyIcon: { width: 72, height: 72, borderRadius: 20, background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(148, 163, 184, 0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', marginBottom: 20 },
  jobsGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 20 },
  jobCard: { padding: 22, display: 'flex', flexDirection: 'column', gap: 16 },
  cardHeader: { display: 'flex', alignItems: 'flex-start', gap: 14 },
  companyLogo: { width: 48, height: 48, borderRadius: 12, background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.15) 0%, rgba(139, 92, 246, 0.15) 100%)', border: '1px solid rgba(99, 102, 241, 0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#818cf8', flexShrink: 0 },
  cardHeaderContent: { flex: 1, minWidth: 0 },
  jobTitle: { fontSize: 16, fontWeight: 700, color: '#f8fafc', margin: '0 0 4px', lineHeight: 1.3 },
  companyName: { fontSize: 14, fontWeight: 600, color: '#818cf8', margin: 0 },
  bookmarkButton: { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 10, background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(148, 163, 184, 0.15)', color: '#94a3b8', cursor: 'pointer', flexShrink: 0, transition: 'all 0.15s ease' },
  tagRow: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  tag: { display: 'flex', alignItems: 'center', gap: 5, padding: '5px 10px', background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(148, 163, 184, 0.15)', borderRadius: 8, fontSize: 12, fontWeight: 500, color: '#94a3b8' },
  skillsRow: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  cardFooter: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 16, borderTop: '1px solid rgba(148, 163, 184, 0.1)', marginTop: 'auto' },
  salary: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 15, fontWeight: 600, color: '#4ade80' },
  buttonSpinner: { width: 16, height: 16, border: '2px solid rgba(255, 255, 255, 0.3)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.6s linear infinite' },
};

export default JobsPage;

import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, FileCheck, Plus, Briefcase, AlertCircle } from 'lucide-react';
import api from '../../services/api';

const RecruiterJobs = () => {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [profileStatus, setProfileStatus] = useState(null);

  useEffect(() => {
    // Check profile status first
    api.get('/recruiter/profile')
      .then(res => {
        const d = res.data.data;
        if (d) setProfileStatus(d.verification_status);
        else setProfileStatus('new');
      })
      .catch(() => setProfileStatus('new'));

    api.get('/recruiter/jobs')
      .then(res => setJobs(res.data.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const getStatusBadge = (status) => {
    const map = {
      'Approved': 'badge-success',
      'Pending Approval': 'badge-warning',
      'Rejected': 'badge-danger',
      'Closed': 'badge-neutral'
    };
    return <span className={map[status] || 'badge-neutral'}>{status}</span>;
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Manage Jobs</h1>
          <p className="page-subtitle">View and manage the status of your posted job listings.</p>
        </div>
        {profileStatus === 'approved' && (
          <Link to="/recruiter/post-job"
            className="btn-primary">
            <Plus size={18} /> Post New Job
          </Link>
        )}
      </div>

      {profileStatus && profileStatus !== 'approved' && (
        <div className="bg-yellow-500/10 border border-yellow-500/20 text-yellow-500 px-6 py-4 rounded-xl flex items-center gap-4">
          <AlertCircle className="text-yellow-500 shrink-0" size={22} />
          <p className="text-sm font-medium">
            {profileStatus === 'new' ? 'Set up your company profile to start posting jobs.' :
             profileStatus === 'pending_verification' ? 'Your profile is under admin review. Job posting will be enabled once approved.' :
             'Your profile was rejected. Contact support to resolve this.'}
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : jobs.length === 0 ? (
        <div className="card-dark hover-3d p-12 text-center text-muted">
          <Briefcase size={40} className="mx-auto mb-3 opacity-30" />
          <p className="font-semibold">You haven't posted any jobs yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {jobs.map(job => (
            <div key={job.job_id} className="card-dark hover-3d p-6 flex flex-col">
              <div className="flex justify-between items-start mb-4">
                <div>
                  <h3 className="section-title mb-1 leading-tight">{job.title}</h3>
                  <p className="text-xs text-muted font-medium">{job.location} · {job.job_type}</p>
                </div>
                {getStatusBadge(job.status)}
              </div>
              <div className={`grid grid-cols-2 gap-4 my-4 ${job.status !== 'Approved' ? 'opacity-40' : ''}`}>
                <div className="bg-black/20 border border-default rounded-lg p-3 text-center">
                  <Users size={18} className="text-blue-500 mx-auto mb-1" />
                  <p className="text-xl font-bold text-text">{job.applicants}</p>
                  <p className="text-[10px] uppercase tracking-wider text-muted font-semibold mt-0.5">Applicants</p>
                </div>
                <div className="bg-black/20 border border-default rounded-lg p-3 text-center">
                  <FileCheck size={18} className="text-green-500 mx-auto mb-1" />
                  <p className="text-xl font-bold text-text">-</p>
                  <p className="text-[10px] uppercase tracking-wider text-muted font-semibold mt-0.5">Shortlisted</p>
                </div>
              </div>
              {job.status === 'Approved' && (
                <div className="mt-auto pt-4 border-t border-default">
                  <Link to={`/recruiter/applicants?job_id=${job.job_id}`}
                    className="text-sm font-semibold text-primary hover:text-blue-400 transition-colors">
                    View Applicants &rarr;
                  </Link>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default RecruiterJobs;

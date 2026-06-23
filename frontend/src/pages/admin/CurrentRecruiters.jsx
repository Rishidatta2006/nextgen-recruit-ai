import React, { useEffect, useState } from 'react';
import api from '../../services/api';

const CurrentRecruiters = () => {
  const [recruiters, setRecruiters] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/recruiters')
      .then(res => setRecruiters(res.data.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="page-title">Current Recruiters</h1>
        <p className="page-subtitle">All verified and active recruiters on the platform.</p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="card-dark hover-3d overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-black/20 border-b border-default text-muted text-xs uppercase tracking-wide">
                <th className="text-left px-6 py-4 font-semibold">Recruiter Name</th>
                <th className="text-left px-6 py-4 font-semibold">Company</th>
                <th className="text-left px-6 py-4 font-semibold">Email</th>
                <th className="text-left px-6 py-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {recruiters.length === 0 && (
                <tr><td colSpan="4" className="text-center py-12 text-muted">No verified recruiters yet.</td></tr>
              )}
              {recruiters.map(r => (
                <tr key={r.recruiter_id} className="hover:bg-white/5 transition-[background-color]">
                  <td className="px-6 py-4 font-semibold text-text">{r.name}</td>
                  <td className="px-6 py-4 text-[#818cf8] font-semibold">{r.company}</td>
                  <td className="px-6 py-4 text-muted">{r.email}</td>
                  <td className="px-6 py-4">
                    <span className="badge-success">Active</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default CurrentRecruiters;

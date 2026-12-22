import React, { useState } from 'react';
import { Shield, Building, UserCheck, CheckCircle, XCircle } from 'lucide-react';
import api from '../../services/api';

const Approvals = () => {
  const [activeTab, setActiveTab] = useState('recruiters');

  const [recruiters, setRecruiters] = useState([
    { id: 1, name: 'Alice HR', company: 'TechCorp', email: 'alice@techcorp.com', status: 'Pending' },
    { id: 2, name: 'Bob Recruiting', company: 'DevSolutions', email: 'bob@devsolutions.com', status: 'Pending' }
  ]);

  const [jobs, setJobs] = useState([
    { id: 101, title: 'Lead AI Engineer', company: 'FutureNet', type: 'Full-time', status: 'Pending' },
    { id: 102, title: 'DevOps Specialist', company: 'CloudOps', type: 'Contract', status: 'Pending' }
  ]);

  const handleRecruiterAction = (id, action) => {
    setRecruiters(prev => prev.filter(r => r.id !== id));
    // api.post(`/admin/recruiter/${id}/verify`)
  };

  const handleJobAction = (id, action) => {
    setJobs(prev => prev.filter(j => j.id !== id));
    // api.post(`/admin/jobs/${id}/approve`)
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-text flex items-center gap-2">
            <Shield className="text-primary" /> Application Approvals
          </h1>
          <p className="text-muted text-sm mt-1">Review pending recruiter registrations and new job postings.</p>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="flex border-b border-gray-100">
          <button
            className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'recruiters' ? 'text-primary border-b-2 border-primary bg-primary/5' : 'text-muted hover:bg-gray-50'
            }`}
            onClick={() => setActiveTab('recruiters')}
          >
            <UserCheck size={18} /> Pending Recruiters ({recruiters.length})
          </button>
          <button
            className={`flex-1 py-4 text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
              activeTab === 'jobs' ? 'text-primary border-b-2 border-primary bg-primary/5' : 'text-muted hover:bg-gray-50'
            }`}
            onClick={() => setActiveTab('jobs')}
          >
            <Building size={18} /> Pending Jobs ({jobs.length})
          </button>
        </div>

        <div className="p-0">
          {activeTab === 'recruiters' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-muted text-sm">
                  <th className="px-6 py-4 font-medium">Name</th>
                  <th className="px-6 py-4 font-medium">Company</th>
                  <th className="px-6 py-4 font-medium">Email</th>
                  <th className="px-6 py-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {recruiters.map(r => (
                  <tr key={r.id} className="hover:bg-gray-50/50 transition-colors">
                    <td className="px-6 py-4 font-semibold text-text">{r.name}</td>
                    <td className="px-6 py-4 font-medium">{r.company}</td>
                    <td className="px-6 py-4 text-muted">{r.email}</td>
                    <td className="px-6 py-4">
                      <div className="flex justify-end gap-2">
                         <button 
                          onClick={() => handleRecruiterAction(r.id, 'reject')}
                          className="px-3 py-1.5 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg text-xs font-bold transition-colors"
                        >
                          Reject
                        </button>
                        <button 
                          onClick={() => handleRecruiterAction(r.id, 'approve')}
                          className="px-3 py-1.5 text-green-600 bg-green-50 hover:bg-green-100 rounded-lg text-xs font-bold transition-colors"
                        >
                          Verify
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {recruiters.length === 0 && (
                  <tr>
                    <td colSpan="4" className="px-6 py-12 text-center text-muted">No pending recruiters.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}

          {activeTab === 'jobs' && (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 text-muted text-sm">
                  <th className="px-6 py-4 font-medium">Job Title</th>
                  <th className="px-6 py-4 font-medium">Company</th>
                  <th className="px-6 py-4 font-medium">Type</th>
                  <th className="px-6 py-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {jobs.map(j => (
                  <tr key={j.id} className="hover:bg-gray-50/50 transition-colors">
                    <td className="px-6 py-4 font-semibold text-text">{j.title}</td>
                    <td className="px-6 py-4 font-medium">{j.company}</td>
                    <td className="px-6 py-4 text-muted">{j.type}</td>
                    <td className="px-6 py-4">
                      <div className="flex justify-end gap-2">
                        <button 
                          onClick={() => handleJobAction(j.id, 'reject')}
                          className="px-3 py-1.5 text-red-600 bg-red-50 hover:bg-red-100 rounded-lg text-xs font-bold transition-colors"
                        >
                          Reject
                        </button>
                        <button 
                          onClick={() => handleJobAction(j.id, 'approve')}
                          className="px-3 py-1.5 text-green-600 bg-green-50 hover:bg-green-100 rounded-lg text-xs font-bold transition-colors"
                        >
                          Approve
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {jobs.length === 0 && (
                  <tr>
                    <td colSpan="4" className="px-6 py-12 text-center text-muted">No pending jobs.</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

export default Approvals;

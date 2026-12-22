import React, { useEffect, useState } from 'react';
import api from '../../services/api';
import { Users, Shield, User } from 'lucide-react';

const UsersManagement = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/users')
      .then(res => setUsers(res.data.data || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const roleIcon = (role) => role === 'recruiter'
    ? <span className="flex items-center gap-1.5 text-[#a78bfa]"><Shield size={14} /> Recruiter</span>
    : <span className="flex items-center gap-1.5 text-[#818cf8]"><User size={14} /> Applicant</span>;

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div>
        <h1 className="page-title">Users Management</h1>
        <p className="page-subtitle">View all registered users on the platform.</p>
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
                <th className="text-left px-6 py-3 font-semibold">#</th>
                <th className="text-left px-6 py-3 font-semibold">Name</th>
                <th className="text-left px-6 py-3 font-semibold">Email</th>
                <th className="text-left px-6 py-3 font-semibold">Role</th>
                <th className="text-left px-6 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {users.length === 0 && (
                <tr><td colSpan="5" className="text-center py-12 text-muted">No users found.</td></tr>
              )}
              {users.map((u, i) => (
                <tr key={u.user_id} className="hover:bg-white/5 transition-[background-color]">
                  <td className="px-6 py-4 text-muted">{i + 1}</td>
                  <td className="px-6 py-4 font-semibold text-text">{u.name}</td>
                  <td className="px-6 py-4 text-muted">{u.email}</td>
                  <td className="px-6 py-4 font-semibold">{roleIcon(u.role)}</td>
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

export default UsersManagement;
